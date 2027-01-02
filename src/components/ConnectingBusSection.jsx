// ConnectingBusSection Component for Variant A (Multimodal Hub Feeder)
// Shows street bus stops within 200m walking shed of the focused metro station.
import React, { useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { WalkMark } from './ModeMarks';
import BusBadge from './BusBadge';
import { useLineMarks } from '../services/useServiceStatus';
import { withRowLines } from '../utils/operatorNotices';
import WaveDots from './WaveDots';
import RowLive from './RowLive';
import { askBus, busAnswer, busFailure, busHeard, busIsOut, useBusFeed } from './useBusFeed';
import { BusFeedLines, FeedSign } from './FeedDown';
import { useDeviceOffline } from '../utils/useFeedSeries';
import { clockAt, countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { useTranslation } from '../i18n';
import { SPLIT_HEADER, splitHeaderBoxStyle, timeUnitStyle } from './splitStyles';
import { FEEDER_FETCH_BATCH, visibleFeederCodes, fetchFeederArrivals, createLatestGuard } from '../services/feederArrivalFetch';
import {
  EMT_CACHE_TTL_MS,
  fetchStopArrivals,
  getEmtCachedArrivals,
  getEmtLastFailure,
  isEmtInFlight,
  normalizeStopCode,
  projectEmtArrivals,
} from '../services/emtArrivalService';
import { centreGesture, centreFetchPolicy, withPrefetchBuffer, PREFETCH_BUFFER_M, BUDGET_RETRY_MS, ANCHOR_MAX_AGE_MS } from '../utils/centrePinBuffer';
import { pickWalkSet, WALK_RADIUS_BUS_METRES } from '../utils/walkRadius';
import { getAllBusStops } from '../data/emtData';
import { stopKey } from '../data/metrobusData';
import { fetchMetrobusArrivals, getMetrobusCachedArrivals, getMetrobusLastFailure } from '../services/metrobusArrivalService';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { EMT, METROBUS, busNetworkOf, isMetrobus, withNetwork } from '../services/journeyPlanner/legMode';

const asMetrobus = (rows) => withNetwork(rows, METROBUS);
const asEmt = (rows) => withNetwork(rows, EMT);
const stopCodeOf = (stop) => normalizeStopCode(stop.stopCode || stop.code || stop.id);
// A stop is its network plus its code (ADR-0018 decision 7): EMT and MetroBus both have a 721. EMT and Shared
// Stops keep the plain number, so the EMT cache and in-flight checks take the key as it is.
const stopKeyOf = (stop) => {
  const code = stopCodeOf(stop);
  return code && isMetrobus(stop.network) ? stopKey(METROBUS, code) : code;
};

/** Arrivals for a feeder stop: EMT for EMT stops, MetroBus for MetroBus-only ones, both merged for a Shared Stop. */
const feederFetcher = (feeders) => {
  const byKey = new Map(feeders.map((s) => [stopKeyOf(s), s]));
  return async (key, options) => {
    const stop = byKey.get(key);
    const code = stop ? stopCodeOf(stop) : key; // a prefetched EMT stop is not a feeder: its key is its number
    const mbLines = isMetrobus(stop?.network) ? stop.lines : stop?.metrobusLines;
    if (!mbLines?.length) return fetchStopArrivals(code, options).then(asEmt);
    const mbRows = fetchMetrobusArrivals(code, { lines: mbLines.map(String) }).then(asMetrobus, () => []);
    if (isMetrobus(stop.network)) return mbRows;
    const [emt, mb] = await Promise.all([fetchStopArrivals(code, options).then(asEmt), mbRows]);
    return [...emt, ...mb].sort((a, b) => (a.dueSeconds ?? Infinity) - (b.dueSeconds ?? Infinity));
  };
};

// The networks a stop is asked on: EMT for EMT stops, MetroBus for MetroBus-only ones, both for a Shared Stop.
const stopNetworks = (stop) => [
  ...(isMetrobus(stop.network) ? [] : [{ network: EMT, cached: getEmtCachedArrivals, failure: getEmtLastFailure }]),
  ...(isMetrobus(stop.network) || stop.metrobusLines?.length ? [{ network: METROBUS, cached: getMetrobusCachedArrivals, failure: getMetrobusLastFailure }] : []),
];
const ofNetwork = (row, network) => isMetrobus(row.network) === (network === METROBUS);

/**
 * A stop's cached rows with its networks merged, or null while any network has neither a cache nor a failure.
 * A network that failed adds no rows, so a Shared Stop with one answer and one failure shows the answer
 * (null again when none has rows, so a stop with nothing cached is still fetched).
 */
function cachedStopRows(stop) {
  const code = stopCodeOf(stop);
  if (!code) return null;
  const parts = stopNetworks(stop).map((n) => ({ rows: n.cached(code), failed: Boolean(n.failure(code)), network: n.network }));
  if (parts.some((p) => !p.rows && !p.failed) || parts.every((p) => !p.rows)) return null;
  return parts.flatMap((p) => (p.rows ? withNetwork(p.rows, p.network) : [])).sort((a, b) => (a.dueSeconds ?? Infinity) - (b.dueSeconds ?? Infinity));
}

const stopFailed = (stop) => stopNetworks(stop).some((n) => n.failure(stopCodeOf(stop)));

// Seeds each stop from its cache; a MetroBus stop never shows EMT rows.
function buildCachedArrivalsMap(feeders) {
  const map = {};
  for (const stop of feeders || []) {
    const cached = cachedStopRows(stop);
    if (cached) map[stopKeyOf(stop)] = cached;
  }
  return map;
}

const byDue = (a, b) => (a.dueSeconds ?? Infinity) - (b.dueSeconds ?? Infinity);
const lineNames = (lines) => (Array.isArray(lines) ? lines : []).map((l) => String(typeof l === 'object' && l !== null ? (l.line ?? l.id ?? '') : l)).filter(Boolean);

// A card's retry waits while the map moves and takes its request from the centre pin's budget (ADR-0013).
const pinAllows = async (alive) => {
  for (;;) {
    if (!alive.current) await new Promise(() => {}); // the card stopped loading: send nothing
    const { active, moving } = centreGesture.getState();
    if (!active || (!moving && centreFetchPolicy.take())) return;
    await new Promise((resolve) => { setTimeout(resolve, BUDGET_RETRY_MS); });
  }
};

/**
 * One network of one card (ADR-0039). The section's fetch is the first try; only a card that loads and has no live buses starts a
 * series of retries, until an answer with buses. A card has no refresh of its own while it is live.
 */
const useCardFeed = ({ network, stop, stored, heard, loading, offline, now, onRows }) => {
  const code = stopCodeOf(stop);
  const mb = network === METROBUS;
  const lines = lineNames(mb && !isMetrobus(stop.network) ? stop.metrobusLines : stop.lines);
  const failed = Boolean(network && busFailure(network, code));
  const answered = failed || (heard && Boolean(stored)); // a stop that left the list and came back may have lost its entry
  const held = (answered && stored ? stored : []).filter((a) => ofNetwork(a, network));
  const rows = projectEmtArrivals(held, now);
  const ranOut = held.length > 0 && !rows.length; // every live bus has left: only the operator knows what comes next (ADR-0038)
  const watch = loading && Boolean(network) && (offline || busIsOut(network, code) || (answered && (failed || !rows.length)));
  const alive = useRef(false);
  alive.current = watch;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const ask = async (again) => {
    if (!again && answered && !ranOut) return busAnswer(network, code, rows);
    await pinAllows(alive);
    const answer = await askBus(network, code, lines, true);
    if (!answer.fetchError) onRows(stopKeyOf(stop), network, answer);
    return answer;
  };
  return useBusFeed({ network, code, lines, now, watch, ask, fallback: stored, hasRows: !failed && rows.length > 0 });
};

// Split view is an overview: each stop card lists only the soonest arrivals.
const MAX_CARD_ARRIVALS = 3;

const FeederCard = ({ stop, stored, heard, loading, asked, offline, onRows, now, marks, theme, compact, showDistance, dueLabel, onSelect }) => {
  const { t } = useTranslation();
  const cleanCode = stopCodeOf(stop);
  const emt = useCardFeed({ network: isMetrobus(stop.network) || !cleanCode ? null : EMT, stop, stored, heard, loading, offline, now, onRows });
  const mb = useCardFeed({ network: cleanCode && (isMetrobus(stop.network) || stop.metrobusLines?.length) ? METROBUS : null, stop, stored, heard, loading, offline, now, onRows });
  const feeds = [emt, mb].filter((f) => f.network);
  const down = feeds.filter((f) => f.down);
  const projected = stored ? projectEmtArrivals(stored, now) : stored;
  // Every row expired: the stop said nothing new, so show the placeholders, not "no buses".
  const expired = Array.isArray(stored) && stored.length > 0 && projected.length === 0;
  const liveArrivals = expired ? null : projected;
  // A down network shows only its timetable rows, and a working one those of its diverted lines, beside the live rows, in time order.
  const timetabled = (down.length > 0 || feeds.some((f) => f.rows.length)) && [
    ...(projected ?? []).filter((a) => !down.some((f) => ofNetwork(a, f.network))),
    ...feeds.flatMap((f) => f.rows),
  ].sort(byDue);

  // Still waiting for this stop's answer: shown on the placeholder rows only, so a stop that
  // answered with nothing reads as "no data", not as loading.
  const waiting = loading && (expired ? feeds.some((f) => !f.series.settled) : !liveArrivals && (asked || !stopFailed(stop))); // failed and not asked again: no dots for ever
  const checking = feeds.some((f) => f.loading); // the timetable of a down network is on its way

  const itemsToRender = timetabled ? timetabled
    : (liveArrivals !== null && liveArrivals !== undefined)
    ? liveArrivals
    : Array.isArray(stop.arrivals)
      ? stop.arrivals
      : (Array.isArray(stop.lines) && stop.lines.length > 0 && typeof stop.lines[0] === 'object' && stop.lines[0] !== null && 'destination' in stop.lines[0])
        ? stop.lines
        : Array.isArray(stop.lines)
          ? stop.lines.map((lineId) => ({
              line: String(lineId),
              destination: '...',
              dueSeconds: null,
              isLive: false,
              network: busNetworkOf(stop),
            }))
          : [];

  return (
    <div
      data-testid="feeder-card"
      onClick={() => onSelect && onSelect(stop)}
      title={t('bus.openStop')}
      style={{
        cursor: onSelect ? 'pointer' : 'default',
        background: 'var(--bg-hover, rgba(255, 255, 255, 0.04))',
        borderRadius: 10,
        padding: '8px 10px',
        border: '1px solid var(--border-color, rgba(255, 255, 255, 0.1))',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      {/* Feeder stop header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              fontSize: compact ? '0.58rem' : '0.72rem',
              fontWeight: 800,
              background: isMetrobus(stop.network) ? METROBUS_COLOR : 'rgba(214, 40, 40, 0.18)',
              color: isMetrobus(stop.network) ? '#1a1a1a' : 'var(--status-off-text)',
              padding: compact ? '2px 4px' : '2px 6px',
              borderRadius: 4,
              flexShrink: 0,
              ...(compact ? { flexDirection: 'column', lineHeight: 1.1, textAlign: 'center' } : {}),
            }}
          >
            {cleanCode && compact ? (
              <>
                <span>P-</span>
                <span>{cleanCode}</span>
              </>
            ) : cleanCode ? `P-${cleanCode}` : 'EMT'}
          </span>
          <span
            style={{
              fontSize: '0.84rem',
              fontWeight: 700,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              lineHeight: 1.25,
              wordBreak: 'break-word',
              whiteSpace: 'normal',
              color: 'var(--text-primary)',
              flex: 1,
              minWidth: 0,
            }}
            title={stop.stopName || t('bus.stopFallback')}
          >
            {stop.stopName || t('bus.stopFallback')}
          </span>
        </div>
        {showDistance && (
          <span
            style={{
              fontSize: '0.74rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
          >
            <WalkMark size={12} />
            {stop.walkMin} min
          </span>
        )}
      </div>

      {/* Feeder lines departure rows. One block, so the empty live region of a good feed takes no gap. */}
      <div style={{ marginTop: 2 }}>
        <BusFeedLines feeds={feeds} theme={theme} compact={compact} diversion={itemsToRender.slice(0, MAX_CARD_ARRIVALS).some((a) => a.diverted)} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {itemsToRender.length === 0 ? (
          <div
            data-testid="feeder-no-arrivals"
            style={{
              padding: '5px 8px',
              textAlign: 'center',
              fontSize: '0.74rem',
              color: 'var(--text-secondary)',
              background: 'rgba(0, 0, 0, 0.1)',
              borderRadius: 6,
              ...(compact ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : {}),
            }}
          >
            {checking ? <WaveDots size={4} />
              : t(feeds.length && feeds.every((f) => f.over) ? 'stationPanel.serviceEnded' : down.find((f) => f.emptyKey)?.emptyKey ?? 'stationPanel.noInfoShort')}
          </div>
        ) : (
          itemsToRender.slice(0, MAX_CARD_ARRIVALS).map((busObj, bIdx) => {
            const dueSec = busObj.dueSeconds ?? busObj.seconds;
            const heat = busObj.diverted ? 'var(--text-secondary)' : countdownHeat(dueSec ?? 0, theme);
            return (
              <div
                key={bIdx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '3px 4px',
                  borderRadius: 6,
                  background: 'var(--bg-inset)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                  <BusBadge line={busObj.line} network={busObj.network} size="sm" mark={(isMetrobus(busObj.network) ? marks.metrobus : marks.emt)[busObj.line]} />
                  <span
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      lineHeight: 1.2,
                      wordBreak: 'break-word',
                      whiteSpace: 'normal',
                      flex: 1,
                      minWidth: 0,
                    }}
                    title={busObj.destination}
                  >
                    {busObj.destination || '...'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, marginLeft: 8 }}>
                  {/* The two-column view keeps only the sign of a diverted line: the destination needs the width, and the tabs show the rest (#578). */}
                  {dueSec != null && (!compact || busObj.diverted) && (busObj.scheduled ? <FeedSign down compact={compact} diverted={busObj.diverted} theme={theme} /> : <RowLive row={busObj} now={now} />)}
                  <span
                    style={{
                      fontSize: '0.90rem',
                      fontWeight: 800,
                      fontVariantNumeric: 'tabular-nums',
                      color: heat,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {dueSec === null || dueSec === undefined ? (
                      waiting
                        ? <WaveDots size={4} />
                        : <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>···</span>
                    ) : dueSec <= 30 ? (
                      countdownLabel(dueSec, dueLabel)
                    ) : (
                      <>
                        {countdownLabel(dueSec, dueLabel, clockAt(busObj.targetTimestamp ?? now + dueSec * 1000))}
                        {countdownUnit(dueSec) && (
                          <span style={timeUnitStyle({ compact, unit: countdownUnit(dueSec), baseFontSize: '0.70rem' })}>
                            {compact && countdownUnit(dueSec) === 'min' ? '′' : t(`common.${countdownUnit(dueSec)}`)}
                          </span>
                        )}
                      </>
                    )}
                  </span>
                </div>
              </div>
            );
          })
        )}
        </div>
      </div>
    </div>
  );
};

export const ConnectingBusSection = ({
  feeders,
  theme = 'dark',
  showDistance = true,
  compact = false,
  // False while the bus list is out of view (e.g. the metro-only tab): nothing fetches.
  active = true,
  onSelectFeederStop,
  stationCoords = null,
  network, // 'emt' or 'metrobus' on that network's tab (#235); undefined lists both
}) => {
  const { t } = useTranslation();
  // Split view: N′ instead of "N min", short due label, no live dot.
  const dueLabel = t(compact ? 'common.dueShort' : 'common.due');

  const stopCodes = useMemo(() => {
    if (!Array.isArray(feeders)) return [];
    return feeders.map(stopKeyOf).filter(Boolean);
  }, [feeders]);
  const stopCodesKey = stopCodes.join(',');
  const feedersRef = useRef(feeders);
  useEffect(() => { feedersRef.current = feeders; }, [feeders]); // before the fetch effect, so it reads the latest

  const [activeCodesKey, setActiveCodesKey] = useState(stopCodesKey);
  const [liveArrivalsMap, setLiveArrivalsMap] = useState(() => buildCachedArrivalsMap(feeders));
  const heard = useRef(null); // the stops whose rows in the map are a whole answer, from the cache or a fetch
  heard.current ??= new Set(Object.keys(liveArrivalsMap));
  const offline = useDeviceOffline();

  // The lines of the cards, listed and live, per network: a line name counts only within its own (ADR-0033 decision 10).
  const [emtLines, mbLines] = useMemo(() => [false, true].map((mb) => withRowLines([...new Set((feeders || []).flatMap((s) => (
    lineNames(isMetrobus(s.network) === mb ? s.lines : mb && s.metrobusLines)
  )))],
  Object.values(liveArrivalsMap).flat().filter((a) => isMetrobus(a.network) === mb))), [feeders, liveArrivalsMap]);
  // Counts bus times down between fetches, with no extra request; the interval stops on unmount.
  const [now, setNow] = useState(Date.now);
  const emtMarks = useLineMarks('emt', emtLines, now);
  const mbMarks = useLineMarks('metrobus', mbLines, now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // When each stop's answer landed, so an empty answer is carried over only while young.
  const answeredAt = useRef({});
  const cachedMap = (list) => {
    const map = buildCachedArrivalsMap(list);
    // A cached answer is at most one TTL old: never stamp it younger than that, nor over a stamp already held.
    Object.keys(map).forEach((code) => { answeredAt.current[code] ??= Date.now() - EMT_CACHE_TTL_MS; heard.current.add(code); });
    return map;
  };

  // The stop list changed: cached rows go over the entries already held. A stop that stays keeps its entry, because a list
  // change alone starts no request. One that left and returns keeps rows not yet due, or an answer younger than the fetch
  // anchor (it blocks a new request, so the dots would pulse with none running); an older one would show "nothing" (#338).
  if (activeCodesKey !== stopCodesKey) {
    setActiveCodesKey(stopCodesKey);
    const seeded = cachedMap(feeders);
    const stayed = new Set(activeCodesKey.split(','));
    setLiveArrivalsMap((prev) => ({
      ...Object.fromEntries(Object.entries(prev).filter(([code, rows]) => stayed.has(code) || projectEmtArrivals(rows, now).length > 0
        || now - (answeredAt.current[code] ?? 0) < ANCHOR_MAX_AGE_MS)),
      ...seeded,
    }));
  }

  // #109: only the nearest batch of stops fetches; a sentinel after the last card
  // widens the batch as the user scrolls, so a dense area never polls every stop.
  const [fetchLimit, setFetchLimit] = useState(FEEDER_FETCH_BATCH);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden === true
  );
  const sentinelRef = useRef(null);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => setPageHidden(document.hidden === true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // A different hub starts from the nearest batch again; an anchor refresh keeps its reach.
  const [prevFirstCode, setPrevFirstCode] = useState(stopCodes[0]);
  if (prevFirstCode !== stopCodes[0] && !stopCodes.slice(0, fetchLimit).includes(prevFirstCode)) {
    setPrevFirstCode(stopCodes[0]);
    setFetchLimit(FEEDER_FETCH_BATCH);
  }

  const fetchCodes = visibleFeederCodes(stopCodes, { limit: fetchLimit, active, pageHidden });
  // Stable key: an unchanged nearest set causes no effect re-run.
  const fetchCodesKey = fetchCodes.join(',');
  const hasMore = stopCodes.length > fetchLimit;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!active || !hasMore || !node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setFetchLimit((n) => n + FEEDER_FETCH_BATCH);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [active, hasMore, fetchLimit]);

  // Centre pin (ADR-0013): while the pin follows the map, fetching waits for the gesture to settle, reuses
  // the fetch anchor and prefetches a small buffer, all inside a hard request budget.
  const gesture = useSyncExternalStore(centreGesture.subscribe, centreGesture.getState, centreGesture.getState);
  const buffered = gesture.active && Array.isArray(stationCoords);
  const moving = buffered && gesture.moving;
  const [retryTick, setRetryTick] = useState(0);
  const [asked, setAsked] = useState([]); // the stops the running fetch round asks for
  const pinKey = buffered ? stationCoords.join(',') : '';

  // A mounted-again section has lost its rows, so the anchor's "already requested" list must not hide the stops from it (the request budget stays).
  useEffect(() => { centreFetchPolicy.reset(); }, []);
  // An answer is right for its stop wherever the pin is now, so only an unmounted section drops it (#338; #136 dropped answers after a move).
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Non-blocking strictly on-demand arrival fetch adhering to "Train-First, Then Bus"
  useEffect(() => {
    if (!fetchCodesKey || moving || offline) return undefined; // nothing is sent without a connection
    // Latest wins for the queue only: a round for a pin position the centre pin has left stops sending (#136).
    const guard = createLatestGuard();
    const ticket = guard.next();
    let retry = null;

    let codes = fetchCodesKey.split(',');
    if (buffered) {
      // The MetroBus tab (#235): MetroBus stops check their own cache, and no EMT stop is prefetched.
      const bufferCodes = !feedersRef.current.some((s) => !isMetrobus(s.network)) ? [] : pickWalkSet(getAllBusStops(), stationCoords, {
        getCoords: (stop) => stop.coordinates,
        getKey: (stop) => String(stop.stopCode || stop.code || ''),
        radiusMetres: WALK_RADIUS_BUS_METRES + PREFETCH_BUFFER_M,
        allowFallback: false,
      }).items.map(({ item }) => normalizeStopCode(item.stopCode || item.code)).filter(Boolean);
      const plan = centreFetchPolicy.plan({
        pin: stationCoords,
        codes: withPrefetchBuffer(codes, bufferCodes),
        isCached: (c) => {
          const stop = feedersRef.current.find((s) => stopKeyOf(s) === c);
          return stop ? cachedStopRows(stop) !== null : getEmtCachedArrivals(c) !== null;
        },
        isInFlight: isEmtInFlight, // a MetroBus key never matches an EMT request
      });
      codes = plan.fetch;
      // Rows whose data is already cached show it now (no skeleton flicker for reused stops).
      setLiveArrivalsMap((prev) => ({ ...prev, ...cachedMap(feedersRef.current) }));
      if (plan.skipped.length) retry = setTimeout(() => setRetryTick((n) => n + 1), BUDGET_RETRY_MS);
    }
    setAsked(codes);
    if (codes.length === 0) return () => { guard.invalidate(); clearTimeout(retry); };

    // Each stop fills its own card the moment it answers; a slow stop never holds the others back.
    fetchFeederArrivals(codes, {
      fetcher: feederFetcher(feedersRef.current),
      shouldContinue: () => guard.isCurrent(ticket),
      onArrivals: (code, arrivals) => {
        if (!mounted.current) return;
        answeredAt.current[code] = Date.now();
        heard.current.add(code);
        const stop = feedersRef.current.find((s) => stopKeyOf(s) === code);
        // An answer with buses ends the outage of its network, whoever asked.
        (stop ? stopNetworks(stop) : []).forEach((n) => {
          if (!n.failure(stopCodeOf(stop)) && arrivals.some((a) => ofNetwork(a, n.network))) busHeard(n.network, stopCodeOf(stop));
        });
        setLiveArrivalsMap((prev) => ({ ...prev, [code]: arrivals }));
      },
    });

    return () => {
      guard.invalidate();
      clearTimeout(retry);
    };
    // pinKey/stationCoords belong to the same position as fetchCodesKey; moving and the retry tick re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCodesKey, moving, buffered, pinKey, retryTick, offline]);

  const onRows = (key, network, rows) => {
    answeredAt.current[key] = Date.now();
    setLiveArrivalsMap((prev) => ({ ...prev, [key]: [...(prev[key] ?? []).filter((a) => !ofNetwork(a, network)), ...rows].sort(byDue) }));
  };

  if (!feeders || feeders.length === 0) {
    return (
      <div style={{ padding: '16px 12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('bus.noStops')}</p>
      </div>
    );
  }

  const listsEmt = network !== 'metrobus';
  const listsMetrobus = network !== 'emt';
  return (
    <div className="connecting-bus-feeder-section" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div data-drag-surface="true" style={splitHeaderBoxStyle(compact)}>
        <span
          style={{
            fontSize: compact ? SPLIT_HEADER.titleFontSize : '0.74rem',
            fontWeight: 800,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: compact ? SPLIT_HEADER.gap : 6,
          }}
        >
          {listsEmt && <span
            style={{
              fontSize: compact ? SPLIT_HEADER.emtBadge.fontSize : '0.58rem',
              fontWeight: 900,
              background: '#D62828',
              color: '#ffffff',
              padding: compact ? SPLIT_HEADER.emtBadge.padding : '1px 4px',
              borderRadius: 3,
              letterSpacing: '0.04em',
              lineHeight: 1.2,
            }}
          >
            EMT
          </span>}
          {/* each network the list holds leads it with its mark (#235: the EMT and MetroBus tabs show only theirs) */}
          {listsMetrobus && <span
            style={{
              fontSize: compact ? SPLIT_HEADER.emtBadge.fontSize : '0.58rem',
              fontWeight: 900,
              background: METROBUS_COLOR,
              color: '#1a1a1a',
              padding: compact ? SPLIT_HEADER.emtBadge.padding : '1px 4px',
              borderRadius: 3,
              letterSpacing: '0.04em',
              lineHeight: 1.2,
            }}
          >
            MB
          </span>}
          <span>{t('bus.heading')}</span>
        </span>
        {showDistance && (
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
            }}
          >
            {feeders.length === 1 ? t('bus.oneStop') : t('journey.stops', { n: feeders.length })}
          </span>
        )}
      </div>

      {feeders.map((stop, sIdx) => {
        const key = stopKeyOf(stop);
        return (
          <FeederCard
            key={key || sIdx}
            stop={stop}
            stored={key ? liveArrivalsMap[key] : null}
            heard={heard.current.has(key)}
            loading={fetchCodes.includes(key)}
            asked={asked.includes(key)}
            offline={offline}
            onRows={onRows}
            now={now}
            marks={{ emt: emtMarks, metrobus: mbMarks }}
            theme={theme}
            compact={compact}
            showDistance={showDistance}
            dueLabel={dueLabel}
            onSelect={onSelectFeederStop}
          />
        );
      })}
      {hasMore && <div ref={sentinelRef} data-testid="feeder-more-sentinel" style={{ height: 1 }} />}
    </div>
  );
};

export default ConnectingBusSection;
