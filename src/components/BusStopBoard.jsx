// BusStopBoard Component: Dedicated departure board for an EMT bus stop node (EMT-only card).
// Perfectly mirrors the visual layout, typography, and design of StationPanel (Metro station view).
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Accessibility, X, Maximize2, Minimize2 } from 'lucide-react';
import BusBadge from './BusBadge';
import SheetHandle, { keepTap } from './SheetHandle';
import BoardStatusButton from './BoardStatusButton';
import { SwitchRow } from './NoticeLine';
import { useCurrentNotices, useStopNotices, useTodayNotices } from '../services/useServiceStatus';
import { lineMarks, noticesBySeriousness, withRowLines, withStopNotices } from '../utils/operatorNotices';
import WaveDots from './WaveDots';
import { clockAt } from '../utils/countdownHeat';
import { useWindowLayout } from '../utils/useWindowLayout';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill } from './StationPanel';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import { reportUsage, usageStopName } from '../utils/telemetry';
import { ArrivalsHead, ArrivalDueCell, ARRIVAL_ROW_HEIGHT_PX as ROW_HEIGHT_PX } from './ArrivalsTableParts';
import { useGetMeHere } from './journey/useGetMeHere';
import { EmtMark, MetrobusMark } from './ModeMarks';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { EMT, METROBUS, isMetrobus, withNetwork } from '../services/journeyPlanner/legMode';
import StationTimetable, { TimetableFill } from './StationTimetable';
import { askBus, useBundledTimes, useBusFeed } from './useBusFeed';
import { BusFeedLines } from './FeedDown';
import {
  getEmtCachedArrivals,
  normalizeStopCode,
  projectEmtArrivals,
  EMT_CACHE_TTL_MS,
} from '../services/emtArrivalService';
import {
  fetchMetrobusTimetable,
  getMetrobusLastFailure,
  metrobusTimetableFill,
  matchMetrobusLine,
  METROBUS_CACHE_TTL_MS,
} from '../services/metrobusArrivalService';
import { serviceDayOf } from '../services/stationTimetable';
import { visibleInterval } from '../utils/visibleInterval';
import { sidePanelStyle, BOTTOM_SHEET_STYLE } from '../utils/layout';

const dueOf = (a) => a.dueSeconds ?? a.seconds ?? 0;

export const BusStopBoard = ({
  stop,
  theme = 'dark',
  onClose,
  onSelectLine,
  userLocation,
  getFix,
  liveFixChannel,
  onJourneyOverlayChange,
  onJourneyOpenChange,
}) => {
  const { t } = useTranslation();
  const { landscape, sideways } = useWindowLayout();
  const [isExpanded, setIsExpanded] = useState(false);
  // A sideways phone's panel has one size: the mark is then no expand button.
  const expandMark = sideways ? {} : { 'aria-label': t('stationPanel.toggleExpandAria'), onClick: () => setIsExpanded((v) => !v), title: isExpanded ? t('stationPanel.collapseView') : t('stationPanel.expandView'), style: { cursor: 'pointer' } };
  const wasExpanded = useRef(false); // size before Timetable opened

  const journeySheet = useJourneySheet({ landscape, isExpanded, setIsExpanded, onOverlayChange: onJourneyOverlayChange, onClose });
  const guardRef = useRef(journeySheet.guard); // Escape reads the latest guard (the trip may have started since)
  guardRef.current = journeySheet.guard;
  const cardRef = useRef(null);
  const {
    handleProps,
    cardStyle: dragStyle,
    isDragging,
    isDismissing,
    triggerDismiss,
  } = useDragToDismiss({
    cardRef,
    onDismiss: onClose,
    onExpand: () => setIsExpanded(true),
    isExpanded,
    allowUpward: !sideways, // the side panel of a sideways phone has one size
    ...journeySheet.dragProps,
    enabled: Boolean(stop),
    landscape,
    threshold: 70,
  });

  const rawCode = stop ? String(stop.stopCode || stop.code || stop.id || '') : '';
  const cleanCode = normalizeStopCode(rawCode);
  // MetroBus-only stop (#197), or a Shared Stop carrying its MetroBus lines; a Shared Stop has one code in both networks.
  const isMetrobusOnly = isMetrobus(stop?.network);
  const mbLineKey = (isMetrobusOnly ? stop.lines : stop?.metrobusLines || []).map((l) => String(l?.line ?? l)).join(',');
  const mbLines = useMemo(() => (mbLineKey ? mbLineKey.split(',') : []), [mbLineKey]); // keyed on the text so a new stop object keeps the effect and its interval
  const hasMetrobus = mbLines.length > 0;
  const hasEmt = Boolean(stop) && !isMetrobusOnly;

  const stopCoords = stop?.coordinates;
  const stopName = stop?.name || stop?.stopName || t('bus.stopFallback');
  const journeyDestination = useMemo(
    () => (stopCoords ? { kind: 'busStop', id: cleanCode, name: stopName, coordinates: stopCoords } : null),
    [stopCoords, cleanCode, stopName],
  );
  const journey = useGetMeHere(cleanCode, userLocation, getFix);
  const journeyIsOpen = journey.open;
  useEffect(() => {
    onJourneyOpenChange?.(journeyIsOpen);
    return () => onJourneyOpenChange?.(false);
  }, [journeyIsOpen, onJourneyOpenChange]);

  // Now | Timetable (#166): opens on Now, resets per stop, never persisted.
  const [viewState, setViewState] = useState({ id: null, view: 'now' });
  const bodyRef = useRef(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [viewState]);
  const pillRef = useRef(null);
  const [pillHeight, setPillHeight] = useState(0);
  useEffect(() => {
    const el = pillRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setPillHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewState]);
  const [now, setNow] = useState(Date.now);
  const dayKey = serviceDayOf(new Date(now)).key;
  // Ticks like StationPanel's clock, so Leave now and the 2 h fill window stay current between fetches.
  useEffect(() => {
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, []);

  // MetroBus stop timetable (#197): its own request, which can take seconds, so the live rows do not wait for it.
  const [api, setApi] = useState({ id: null });
  useEffect(() => {
    if (!hasMetrobus || !cleanCode) return undefined;
    let isMounted = true;
    const load = () => {
      if (navigator.onLine === false) return;
      const day = serviceDayOf(new Date()).key;
      fetchMetrobusTimetable(cleanCode).catch(() => null).then((times) => {
        if (!isMounted) return;
        // same short name as the live rows (161A -> 161)
        setApi({ id: cleanCode, day, times: (times ?? []).map((d) => ({ ...d, line: matchMetrobusLine(d.line, mbLines) })), failed: times === null || Boolean(getMetrobusLastFailure(cleanCode, 'times')) });
      });
    };
    load();
    const stopInterval = visibleInterval(load, METROBUS_CACHE_TTL_MS); // a failed call is asked again; a good one is cached
    return () => { isMounted = false; stopInterval(); };
  }, [cleanCode, hasMetrobus, mbLines]);

  // Bundled timetable (#204): shows at once; the API's answer for today replaces it, and a failed call leaves it.
  const bundle = useBundledTimes(cleanCode, mbLines, now, hasMetrobus);
  const bundled = Array.isArray(bundle) ? bundle : [];
  const apiDone = api.id === cleanCode && api.day === dayKey;
  const apiReady = apiDone && !api.failed;
  const hasBundle = bundled.length > 0;
  const mbTimes = apiReady ? api.times : bundled;
  const timesKnown = apiReady || hasBundle || (apiDone && bundle !== null);
  const extra = useMemo(
    () => (hasMetrobus ? { departures: mbTimes.map((d) => ({ ...d, network: METROBUS })), lines: mbLines } : undefined),
    [hasMetrobus, mbTimes, mbLines],
  );

  useEffect(() => {
    if (!stop) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
        e.preventDefault();
        e.stopPropagation();
        guardRef.current(triggerDismiss); // On trip this asks first
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stop, triggerDismiss]);

  const stopLines = Array.isArray(stop?.lines)
    ? stop.lines.map((l) => (typeof l === 'object' && l !== null ? String(l.line || l.id || '') : String(l))).filter(Boolean)
    : [];

  // Real arrivals only (#122): fetched live arrivals, or arrivals handed in with
  // the stop. Until the first fetch settles the board shows a loading state.
  const handedIn = Array.isArray(stop?.arrivals)
    ? stop.arrivals
    : (Array.isArray(stop?.lines) && stop.lines.length > 0 && typeof stop.lines[0] === 'object' && stop.lines[0] !== null && 'destination' in stop.lines[0])
      ? stop.lines
      : null;
  // Each network has its own series of tries (ADR-0039), with its own 20 s refresh while it has buses.
  const cached = useMemo(() => (hasEmt && cleanCode ? getEmtCachedArrivals(cleanCode) : null), [hasEmt, cleanCode]);
  const ask = (network) => (again, refresh) => askBus(network, cleanCode, network === METROBUS ? mbLines : stopLines, again || refresh);
  const emtFeed = useBusFeed({
    network: hasEmt && cleanCode ? EMT : null, code: cleanCode, lines: stopLines, now, period: EMT_CACHE_TTL_MS,
    ask: ask(EMT), fallback: cached ?? handedIn,
  });
  const mbFeed = useBusFeed({
    network: hasMetrobus && cleanCode ? METROBUS : null, code: cleanCode, lines: mbLines, now, period: METROBUS_CACHE_TTL_MS,
    ask: ask(METROBUS), times: !timesKnown ? null : apiReady || hasBundle ? mbTimes : 'error',
  });
  const feeds = [hasEmt && emtFeed, hasMetrobus && mbFeed].filter(Boolean);
  // Counted to the clock tick, so rows expire. A down network shows only timetable rows: no old live minutes stay.
  const emtAnswer = emtFeed.series.rows ?? cached;
  const emtArrivals = !hasEmt || emtFeed.down ? [] : withNetwork(emtAnswer ? projectEmtArrivals(emtAnswer, now) : (handedIn ?? []), EMT);
  const mbArrivals = !hasMetrobus || mbFeed.down ? [] : withNetwork(projectEmtArrivals(mbFeed.series.rows ?? [], now), METROBUS);
  const arrivals = [...emtArrivals, ...mbArrivals, ...(hasEmt ? emtFeed.rows : []), ...(hasMetrobus ? mbFeed.rows : [])]
    .sort((a, b) => dueOf(a) - dueOf(b));
  const mbFill = hasMetrobus && !mbFeed.down && (mbFeed.series.settled || hasBundle)
    ? metrobusTimetableFill(mbTimes, mbArrivals, mbLines, new Date(now)).map((d) => ({ ...d, network: METROBUS }))
    : [];
  // Waiting for a first answer, for the round after the page was hidden, or for the timetable of a down network.
  const seeded = emtFeed.series.rows === undefined && (cached ?? handedIn) !== null; // rows handed in stand for the first answer
  const isLoading = arrivals.length === 0 && mbFill.length === 0
    && feeds.some((f) => f.loading || (!f.down && !f.series.settled && !(f.network === EMT && seeded)));
  const headerLines = [
    ...(hasEmt ? stopLines.map((l) => [l, 'emt']) : []),
    ...mbLines.map((l) => [l, METROBUS]),
  ];
  const emtLineIds = hasEmt ? stopLines : [];
  // Line Marks and the Notice Line (ADR-0033 decision 10), each network within its own lines.
  const emtBoardLines = withRowLines(emtLineIds, emtArrivals); // the listed lines miss some that call here
  const mbBoardLines = withRowLines(mbLines, mbArrivals);
  const emtNotices = useCurrentNotices('emt', emtBoardLines, now);
  const mbNotices = useCurrentNotices(METROBUS, mbBoardLines, now);
  const emtMarks = lineMarks(emtNotices);
  const mbMarks = lineMarks(mbNotices);
  const ownNotices = useStopNotices('emt', hasEmt ? cleanCode : null, now);
  const emtToday = useTodayNotices('emt', emtBoardLines, now, emtNotices);
  const mbToday = useTodayNotices(METROBUS, mbBoardLines, now, mbNotices);
  const byLine = noticesBySeriousness([...emtToday.map((n) => ({ ...n, network: 'emt' })), ...mbToday.map((n) => ({ ...n, network: METROBUS }))]);
  const notices = withStopNotices(byLine, ownNotices.map((n) => ({ ...n, network: 'emt' })));
  const markOf = (r) => (isMetrobus(r.network) ? mbMarks : emtMarks)[r.line];
  const view = viewState.id === cleanCode ? viewState.view : 'now';
  if (!stop) return null;

  const displayName = stop.name || stop.stopName || t('bus.stopFallback');
  const stopCode = cleanCode ? `P-${cleanCode}` : '';

  // Two marks and the code under them are flatter, so the header stays low.
  const flat = hasEmt && hasMetrobus ? { height: 16 } : {};
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { reportUsage('feature_open', { feature: 'timetable', name: usageStopName(stop) }); wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setViewState({ id: cleanCode, view: v });
  };
  const pill = <ViewPill view={view} onChange={changeView} t={t} />;
  const statusNetworks = hasEmt ? { network: 'emt', boardLines: emtBoardLines, also: hasMetrobus ? { network: METROBUS, lines: mbBoardLines } : undefined } : { network: METROBUS, boardLines: mbBoardLines };
  // The Timetable has its own button, for its day.
  const viewPill = <SwitchRow pill={pill} block={<BoardStatusButton key={cleanCode} name={displayName} {...statusNetworks} notices={notices} />} />;
  const serviceOver = arrivals.length === 0 && feeds.every((f) => f.series.settled && f.over); // a slow live answer is not declared ended early
  const emptyKey = feeds.find((f) => f.emptyKey)?.emptyKey;
  const fillArrivals = emtArrivals.map((a) => ({ line: a.line, destination: a.destination, seconds: dueOf(a) }));
  // A diverted line stands in the list above, not in the timetable below too.
  const fill = { kind: 'bus', stopId: cleanCode, lineIds: emtFeed.down ? [] : emtLineIds.filter((l) => !emtFeed.diverted.includes(l)), arrivals: fillArrivals, now, extraRows: mbFill, markOf };

  return (
    <>
    <aside
      ref={cardRef}
      className="glass-panel station-panel bus-stop-board"
      data-dismissing={isDismissing ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      {...handleProps}
      aria-label={t(isMetrobusOnly ? 'bus.metrobusStopAria' : 'bus.stopAria', { name: displayName })}
      data-landscape={landscape ? 'true' : 'false'}
      style={{
        position: 'absolute',
        zIndex: 30,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        borderRadius: 'var(--radius)',
        ...(landscape
          ? sidePanelStyle({ isExpanded, sideways })
          : {
              ...BOTTOM_SHEET_STYLE,
              maxHeight: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              height: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              transition: 'max-height 0.36s cubic-bezier(0.32, 0.72, 0, 1), height 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }),
        ...dragStyle,
        ...(journeySheet.height && { height: journeySheet.height, maxHeight: journeySheet.height }),
        ...(!landscape && !isDismissing && {
          transition: isDragging
            ? 'none'
            : 'max-height 0.36s cubic-bezier(0.32, 0.72, 0, 1), height 0.36s cubic-bezier(0.32, 0.72, 0, 1), transform 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
        }),
        ...(isDismissing && {
          animation: 'none',
        }),
      }}
    >
      {/* Top drag handle indicator for swipe-down to dismiss in portrait mode */}
      {!landscape && (
        <SheetHandle isExpanded={isExpanded} onToggle={() => setIsExpanded((v) => !v)} journey={journeySheet} handleProps={handleProps} />
      )}

      {/* Header: stop emblem, stop name, line icons underneath, and live status */}
      <header
        className="station-panel-header"
        onClick={keepTap}
        data-drag-surface="true"
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: '4px 12px', padding: !landscape ? '0 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)',
        }}
        {...(!landscape ? handleProps : {})}
      >
        {/* As wide as the longest word of the name, then it grows: when that does not fit, the buttons go to a second line and no word breaks (as in the Renfe board). */}
        <div style={{ minWidth: 0, width: 'min-content', display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 auto', overflow: 'hidden' }}>
          {/* The marks and the stop code stand one above the other, so the name keeps its room. */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, flexShrink: 0 }}>
          {isMetrobusOnly ? (
            <MetrobusMark
              className="bus-stop-header-emblem"
              data-testid="station-header-icon"
              {...expandMark}
              size={20}
              fontSize="0.60rem"
            />
          ) : (
          <EmtMark
            // Own class (not station-header-icon) so the logo stays a rectangle, not a circle.
            className="bus-stop-header-emblem"
            data-testid="station-header-icon"
            {...expandMark}
            style={{ ...expandMark.style, ...flat }}
            size={20}
            fontSize="0.60rem"
          />
          )}
          {hasEmt && hasMetrobus && <MetrobusMark size={20} fontSize="0.60rem" style={flat} />}
          {stopCode && (
            <span
              data-testid="stop-code"
              style={{
                minWidth: 40, padding: '2px 1px', borderRadius: 4, textAlign: 'center', whiteSpace: 'nowrap', // as wide as a mark; larger text widens it
                fontSize: '0.60rem', fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums',
                background: isMetrobusOnly ? `${METROBUS_COLOR}26` : 'rgba(214, 40, 40, 0.2)',
                color: isMetrobusOnly ? (theme === 'light' ? '#7a5200' : METROBUS_COLOR) : 'var(--status-off-text)',
              }}
            >
              {stopCode}
            </span>
          )}
          </div>

          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
            <h2 style={{
              fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15,
              letterSpacing: 0,
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              overflowWrap: 'break-word',
              minWidth: 0, margin: 0,
            }}>
              {displayName}
            </h2>

            <div
              className="station-header-meta"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                flexWrap: 'nowrap',
                width: 0, minWidth: '100%', overflowX: 'auto', overflowY: 'hidden', // the badge row scrolls, it does not widen the column
                scrollbarWidth: 'none',
              }}
            >
              {headerLines.map(([lineId, network]) => (
                <span
                  key={`${network}-${lineId}`}
                  className="station-header-line-badge"
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    ...busBadgeBox(20), borderRadius: 5,
                    background: isMetrobus(network) ? METROBUS_COLOR : '#D62828', color: isMetrobus(network) ? '#1a1a1a' : '#fff',
                    fontSize: '.72rem', fontWeight: 900, lineHeight: 1, flexShrink: 0,
                  }}
                >
                  {lineId}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0, marginLeft: 'auto' }}>
          {journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
          {landscape && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded((v) => !v);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="station-panel-expand pressable"
              aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
              title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
            >
              {isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          )}

          <button
            onClick={() => journeySheet.guard(triggerDismiss)}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Departures Table */}
      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} tripSheet={{ kind: 'busStop', key: journey.sheetKey, object: stop }} onBack={() => { journey.close(); setIsExpanded(false); }} failure={journey.failure} onRetry={journey.retry} onOpenSettings={journey.openSettings} />
      ) : (
      <div
        ref={bodyRef}
        className="station-panel-body"
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          padding: '0 10px calc(8px + var(--sheet-end, 0px))',
        }}
      >
        {view === 'timetable' ? (
          <StationTimetable key={cleanCode} kind="bus" stopId={cleanCode} lineIds={emtLineIds} now={now} pill={pill} name={displayName} extra={extra} />
        ) : (
          <>
        <div ref={pillRef} style={{ display: 'flow-root', position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          {viewPill}
        </div>
        <BusFeedLines feeds={feeds} theme={theme} diversion={arrivals.some((a) => a.diverted)} />
        {isLoading ? (
          <p
            data-testid="arrivals-loading"
            style={{
              padding: '24px 16px',
              textAlign: 'center',
              fontSize: '.88rem',
              color: 'var(--text-secondary)',
              margin: 0,
            }}
          >
            <WaveDots size={6} />
          </p>
        ) : arrivals.length === 0 ? (
          <p
            data-testid="no-live-arrivals"
            style={{
              padding: '24px 16px',
              textAlign: 'center',
              fontSize: '.88rem',
              color: 'var(--text-secondary)',
              margin: 0,
            }}
          >
            {t(serviceOver ? 'stationPanel.serviceEnded' : emptyKey ?? 'stationPanel.noInfoShort')}
          </p>
        ) : (
          <table className="station-arrivals-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{t('stationPanel.laterArrivalsCaption', { station: displayName })}</caption>
            <ArrivalsHead t={t} top={pillHeight} />
            <tbody>
              {arrivals.map((a, i) => {
                const dueSec = a.dueSeconds ?? a.seconds ?? 0;
                return (
                  <tr
                    key={i}
                    className="station-arrival-row"
                    style={{
                      borderTop: '1px solid var(--border-color)',
                      height: ROW_HEIGHT_PX,
                      cursor: onSelectLine ? 'pointer' : 'default',
                    }}
                    onClick={() => onSelectLine && onSelectLine(a.line, a.network)} // #198 opens the MetroBus line view
                  >
                    <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
                      <BusBadge
                        line={a.line}
                        network={a.network}
                        mark={markOf(a)}
                        className="station-line-badge"
                        style={{
                          ...busBadgeBox(24),
                          borderRadius: 8,
                          fontSize: '.78rem',
                          fontWeight: 900,
                        }}
                      />
                    </td>
                    <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        minWidth: 0,
                      }}>
                        <span style={{
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          fontWeight: 600, fontSize: '0.98rem', color: 'var(--text-primary)',
                          minWidth: 0,
                        }}>
                          {a.destination}
                        </span>
                        {a.wheelchair && (
                          <Accessibility
                            size={14}
                            aria-label={t('common.accessible')}
                            title={t('common.accessibleBus')}
                            style={{
                              color: 'var(--text-secondary)',
                              opacity: 0.8,
                              flexShrink: 0,
                            }}
                          />
                        )}
                      </div>
                    </td>
                    <ArrivalDueCell row={a} dueSec={dueSec} clock={clockAt(a.targetTimestamp ?? now + dueSec * 1000)} theme={theme} now={now} t={t} />
                  </tr>
                );
              })}
              <TimetableFill asRows {...fill} />
            </tbody>
          </table>
        )}
        {arrivals.length === 0 && ( // a return round never hides the fill; EMT stops show it while loading
          <TimetableFill {...fill} />
        )}
          </>
        )}
      </div>
      )}
    </aside>
    {journeySheet.endDialog && <EndTripDialog {...journeySheet.endDialog} />}
    </>
  );
};

export default BusStopBoard;
