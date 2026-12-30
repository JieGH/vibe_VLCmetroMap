// BusStopBoard Component: Dedicated departure board for an EMT bus stop node (EMT-only card).
// Perfectly mirrors the visual layout, typography, and design of StationPanel (Metro station view).
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Accessibility, X, Maximize2, Minimize2 } from 'lucide-react';
import BusBadge from './BusBadge';
import SheetHandle, { keepTap } from './SheetHandle';
import { noticeParts } from './NoticeLine';
import { useCurrentNotices, useStopNotices } from '../services/useServiceStatus';
import { lineMarks, noticesBySeriousness, withRowLines, withStopNotices } from '../utils/operatorNotices';
import WaveDots from './WaveDots';
import { clockAt } from '../utils/countdownHeat';
import { useWindowLayout } from '../utils/useWindowLayout';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill, SwitchRow, LiveFailureBanner } from './StationPanel';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import { reportUsage, usageStopName } from '../utils/telemetry';
import { ArrivalsHead, ArrivalDueCell, ARRIVAL_ROW_HEIGHT_PX as ROW_HEIGHT_PX } from './ArrivalsTableParts';
import { useGetMeHere } from './journey/useGetMeHere';
import { EmtMark, MetrobusMark } from './ModeMarks';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { EMT, METROBUS, isMetrobus, withNetwork } from '../services/journeyPlanner/legMode';
import StationTimetable, { TimetableFill, useServiceEnded } from './StationTimetable';
import {
  fetchStopArrivals,
  getEmtCachedArrivals,
  getEmtLastFailure,
  normalizeStopCode,
  projectEmtArrivals,
  EMT_CACHE_TTL_MS,
} from '../services/emtArrivalService';
import {
  fetchMetrobusArrivals,
  fetchMetrobusTimetable,
  getMetrobusLastFailure,
  metrobusTimetableFill,
  metrobusServiceEnded,
  bundledMetrobusDepartures,
  matchMetrobusLine,
  METROBUS_CACHE_TTL_MS,
} from '../services/metrobusArrivalService';
import { loadMetrobusTimetable } from '../services/stationTimetableData';
import { serviceDayOf } from '../services/stationTimetable';
import { visibleInterval } from '../utils/visibleInterval';
import { sidePanelStyle, BOTTOM_SHEET_STYLE } from '../utils/layout';

const emptyMb = (id) => ({ id, returning: false, arrivals: [], times: [], estFailed: false, timesFailed: false, estDone: false, timesDone: false });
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
  const { t, language } = useTranslation();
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

  const [activeCode, setActiveCode] = useState(cleanCode);
  const [liveArrivals, setLiveArrivals] = useState(() => (cleanCode ? getEmtCachedArrivals(cleanCode) : null));
  const [hasAttemptedFetch, setHasAttemptedFetch] = useState(() => Boolean(cleanCode && getEmtCachedArrivals(cleanCode)));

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
  // Outcome of the last fetch per stop: the service swallows failures, so "failed" and "no buses" look alike in the list.
  const [liveResult, setLiveResult] = useState({ id: null, failed: false });
  const [now, setNow] = useState(Date.now);
  // The cards under the switch: open for one stop and tab, so another starts closed.
  const [noticeOpen, setNoticeOpen] = useState(null);
  const dayKey = serviceDayOf(new Date(now)).key;
  // MetroBus side (#197): estimations and the stop timetable, each with its own failure, fetched in parallel with EMT's.
  const [mb, setMb] = useState(() => emptyMb(null));
  // Ticks like StationPanel's clock, so Leave now and the 2 h fill window stay current between fetches.
  useEffect(() => {
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, []);

  // Adjust state during render when cleanCode changes (React recommended pattern)
  if (activeCode !== cleanCode) {
    setActiveCode(cleanCode);
    const cached = cleanCode ? getEmtCachedArrivals(cleanCode) : null;
    setLiveArrivals(cached);
    setHasAttemptedFetch(Boolean(cached));
  }

  useEffect(() => {
    if (!stop || !cleanCode) return undefined;
    if (!hasEmt) return undefined; // MetroBus-only: no EMT call
    let isMounted = true;

    const loadArrivals = async (force = false) => {
      try {
        const results = await fetchStopArrivals(cleanCode, { forceRefresh: force });
        if (isMounted) {
          setLiveArrivals(results);
          setHasAttemptedFetch(true);
          setLiveResult({ id: cleanCode, failed: Boolean(getEmtLastFailure(cleanCode)) });
        }
      } catch {
        if (isMounted) {
          setHasAttemptedFetch(true);
          setLiveResult({ id: cleanCode, failed: true });
        }
      }
    };

    loadArrivals();

    // Auto-refresh predictions every 20 seconds while board is open
    // Back from hiding the old answer is stale: drop it, so no End of service or No info shows until this round answers.
    const stopInterval = visibleInterval(() => loadArrivals(true), EMT_CACHE_TTL_MS, () => { setLiveResult({ id: null, failed: false }); loadArrivals(); });

    return () => {
      isMounted = false;
      stopInterval();
    };
  }, [cleanCode, stop, hasEmt]);

  useEffect(() => {
    if (!hasMetrobus || !cleanCode) return undefined;
    let isMounted = true;
    // Each call lands on its own: the timetable can take seconds, and the live rows must not wait for it.
    const merge = (patch) => setMb((prev) => ({ ...(prev.id === cleanCode ? prev : emptyMb(cleanCode)), ...patch }));
    const load = (force = false) => {
      const est = fetchMetrobusArrivals(cleanCode, { lines: mbLines, forceRefresh: force }).catch(() => null).then((arrivals) => {
        if (isMounted) merge({ arrivals: arrivals ?? [], estFailed: arrivals === null || Boolean(getMetrobusLastFailure(cleanCode, 'est')), estDone: true });
      });
      const day = serviceDayOf(new Date()).key;
      const tt = fetchMetrobusTimetable(cleanCode).catch(() => null).then((times) => {
        if (!isMounted) return;
        // same short name as the live rows (161A -> 161)
        merge({ times: (times ?? []).map((d) => ({ ...d, line: matchMetrobusLine(d.line, mbLines) })), timesFailed: times === null || Boolean(getMetrobusLastFailure(cleanCode, 'times')), timesDone: true, day });
      });
      Promise.all([est, tt]).then(() => { if (isMounted) merge({ returning: false }); });
    };
    load();
    // Back from hiding, `returning` holds the old settled state off until both calls answer.
    const stopInterval = visibleInterval(() => load(true), METROBUS_CACHE_TTL_MS, () => { merge({ returning: true }); load(true); }); // only while the board is open and visible
    return () => { isMounted = false; stopInterval(); };
  }, [cleanCode, hasMetrobus, mbLines]);

  // Bundled timetable (#204): shows at once; the API's answer for today replaces it, and a failed call leaves it.
  const [bundle, setBundle] = useState({ id: null, day: null, times: [] });
  useEffect(() => {
    if (!hasMetrobus || !cleanCode) return undefined;
    let isMounted = true;
    loadMetrobusTimetable(mbLines)
      .then((data) => { if (isMounted) setBundle({ id: cleanCode, day: dayKey, times: bundledMetrobusDepartures(data, cleanCode, new Date()).map((d) => ({ ...d, line: matchMetrobusLine(d.line, mbLines) })) }); })
      .catch(() => {}); // no bundle: the API call covers it
    return () => { isMounted = false; };
  }, [cleanCode, hasMetrobus, mbLines, dayKey]);
  const bundled = bundle.id === cleanCode && bundle.day === dayKey ? bundle.times : []; // another Service Day's list is dropped at once
  const apiTimesReady = mb.id === cleanCode && mb.timesDone && !mb.timesFailed && mb.day === dayKey;
  const hasBundle = bundled.length > 0;
  const mbTimes = apiTimesReady ? mb.times : bundled;

  const mbReady = mb.id === cleanCode && mb.estDone; // live rows are in
  const mbDone = mbReady && mb.timesDone; // both calls answered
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
  // Counted to the clock tick, so rows expire even when every poll fails.
  const emtArrivals = withNetwork(!hasEmt ? [] : (liveArrivals !== null) ? projectEmtArrivals(liveArrivals, now) : (handedIn || []), EMT);
  const mbArrivals = hasMetrobus && mbReady ? withNetwork(projectEmtArrivals(mb.arrivals, now), METROBUS) : [];
  const arrivals = hasMetrobus
    ? [...emtArrivals, ...mbArrivals].sort((a, b) => dueOf(a) - dueOf(b))
    : emtArrivals;
  const emtSettled = hasEmt && liveResult.id === cleanCode;
  const mbReturning = hasMetrobus && mb.returning;
  const mbFill = hasMetrobus && (mbDone || hasBundle)
    ? metrobusTimetableFill(mbTimes, mbArrivals, mbLines, new Date(now)).map((d) => ({ ...d, network: METROBUS }))
    : [];
  // Loading while every network is waiting for its first answer, or a network is back from hiding with no live row and no MetroBus timetable row.
  const waiting = (hasEmt && hasAttemptedFetch && !emtSettled) || mbReturning;
  const firstLoad = (!hasEmt || (liveArrivals === null && handedIn === null && !hasAttemptedFetch)) && (!hasMetrobus || (!mbReady && !hasBundle)); // a bundled timetable ends the wait
  const isLoading = (waiting && arrivals.length === 0 && mbFill.length === 0) || firstLoad;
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
  const byLine = Object.keys(emtMarks).length || Object.keys(mbMarks).length // without a mark or a notice about this stop the board is as before
    ? noticesBySeriousness([...emtNotices.map((n) => ({ ...n, network: 'emt' })), ...mbNotices.map((n) => ({ ...n, network: METROBUS }))])
    : [];
  const notices = withStopNotices(byLine, ownNotices.map((n) => ({ ...n, network: 'emt' })));
  const markOf = (r) => (isMetrobus(r.network) ? mbMarks : emtMarks)[r.line];
  // Nothing loads while live rows show: no lines are handed in.
  const timetableEnded = useServiceEnded({ kind: 'bus', stopId: cleanCode, lineIds: arrivals.length ? [] : emtLineIds, now });
  if (!stop) return null;

  const displayName = stop.name || stop.stopName || t('bus.stopFallback');
  const stopCode = cleanCode ? `P-${cleanCode}` : '';

  // Two marks and the code under them are flatter, so the header stays low.
  const flat = hasEmt && hasMetrobus ? { height: 16 } : {};
  const view = viewState.id === cleanCode ? viewState.view : 'now';
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { reportUsage('feature_open', { feature: 'timetable', name: usageStopName(stop) }); wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setViewState({ id: cleanCode, view: v });
  };
  const noticeKey = `${cleanCode}|${view}`;
  const block = notices.length ? noticeParts({
    ...(hasEmt ? { network: 'emt', boardLines: emtBoardLines, also: hasMetrobus ? { network: METROBUS, lines: mbBoardLines } : undefined } : { network: METROBUS, boardLines: mbBoardLines }),
    notices, now, block: true, open: noticeOpen === noticeKey, onToggle: (o) => setNoticeOpen(o ? noticeKey : null), t, language,
  }) : null;
  const viewPill = <SwitchRow pill={<ViewPill view={view} onChange={changeView} t={t} />} block={block?.button} />;
  const noticeCards = block?.cards && <div className="notice-line">{block.cards}</div>;
  // Nothing while the first fetch for this stop is still loading.
  const emtFailed = emtSettled && liveResult.failed;
  const mbFailed = hasMetrobus && mbDone && mb.estFailed && mb.timesFailed && !hasBundle; // either call alone is covered by the other
  const settled = (!hasEmt || emtSettled) && (!hasMetrobus || (mbDone && !mbReturning));
  const emtOver = !hasEmt || timetableEnded;
  const mbOver = !hasMetrobus || (mbDone && (!mb.timesFailed || hasBundle) && metrobusServiceEnded(mbTimes, new Date(now)));
  const serviceOver = settled && emtOver && mbOver && arrivals.length === 0; // a slow live answer is not declared ended early
  // A Shared Stop is down only when both networks are; one failing leaves the other's rows useful.
  const netFailed = hasEmt && hasMetrobus ? emtFailed && mbFailed : emtFailed || mbFailed;
  const liveFailure = serviceOver ? null : netFailed ? 'fetch' : (settled && arrivals.length === 0 ? 'empty' : null);
  const fillArrivals = emtArrivals.map((a) => ({ line: a.line, destination: a.destination, seconds: dueOf(a) }));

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
                background: isMetrobusOnly ? `${METROBUS_COLOR}33` : 'rgba(214, 40, 40, 0.2)',
                color: isMetrobusOnly ? (theme === 'light' ? '#7a5200' : METROBUS_COLOR) : (theme === 'light' ? '#a31d1d' : '#ff8a8f'),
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
          <StationTimetable key={cleanCode} kind="bus" stopId={cleanCode} lineIds={emtLineIds} now={now} pill={viewPill} under={noticeCards} closeUnder={() => setNoticeOpen(null)} said={notices} extra={extra} />
        ) : (
          <>
        <div ref={pillRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          {viewPill}
        </div>
        {noticeCards}
        {liveFailure && (
          <LiveFailureBanner
            kind={liveFailure}
            emptyKey="stationPanel.liveFailEmptyBus"
            onOpen={() => changeView('timetable')}
            t={t}
          />
        )}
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
          !liveFailure && !waiting && <p
            data-testid="no-live-arrivals"
            style={{
              padding: '24px 16px',
              textAlign: 'center',
              fontSize: '.88rem',
              color: 'var(--text-secondary)',
              margin: 0,
            }}
          >
            {t(serviceOver ? 'stationPanel.serviceEnded' : 'stationPanel.noInfoShort')}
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
              <TimetableFill asRows kind="bus" stopId={cleanCode} lineIds={emtLineIds} arrivals={fillArrivals} now={now} extraRows={mbFill} markOf={markOf} />
            </tbody>
          </table>
        )}
        {(!hasMetrobus || !firstLoad) && arrivals.length === 0 && ( // a return round never hides the fill; EMT-only stops show it while loading
          <TimetableFill kind="bus" stopId={cleanCode} lineIds={emtLineIds} arrivals={fillArrivals} now={now} extraRows={mbFill} markOf={markOf} />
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
