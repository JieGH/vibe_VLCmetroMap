// BusStopBoard Component: Dedicated departure board for an EMT bus stop node (EMT-only card).
// Perfectly mirrors the visual layout, typography, and design of StationPanel (Metro station view).
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Accessibility, X, Maximize2, Minimize2 } from 'lucide-react';
import BusBadge from './BusBadge';
import WaveDots from './WaveDots';
import { countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { LANDSCAPE_BREAKPOINT_PX } from '../utils/layout';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill, LiveFailureBanner } from './StationPanel';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import RowLive from './RowLive';
import { useGetMeHere } from './journey/useGetMeHere';
import { EmtMark, MetrobusMark } from './ModeMarks';
import { metrobusRouteOn } from '../utils/metrobusRouteSwitch';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { METROBUS, isMetrobus } from '../services/journeyPlanner/legMode';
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

const emptyMb = (id) => ({ id, arrivals: [], times: [], estFailed: false, timesFailed: false, estDone: false, timesDone: false });
const dueOf = (a) => a.dueSeconds ?? a.seconds ?? 0;

const ROW_HEIGHT_PX = 41; // ~15% tighter than 48; keep equal to StationTimetable's ROW_HEIGHT_PX

const useIsLandscape = () => {
  const [landscape, setLandscape] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= LANDSCAPE_BREAKPOINT_PX
  );
  useEffect(() => {
    const onResize = () => setLandscape(window.innerWidth >= LANDSCAPE_BREAKPOINT_PX);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return landscape;
};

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
  const landscape = useIsLandscape();
  const [isExpanded, setIsExpanded] = useState(false);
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
    onCollapse: () => setIsExpanded(false),
    isExpanded,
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
  // A MetroBus-only stop plans only behind ?metrobusRoute=1 (#207).
  const journeyDestination = useMemo(
    () => (stopCoords && (!isMetrobusOnly || metrobusRouteOn()) ? { kind: 'busStop', id: cleanCode, name: stopName, coordinates: stopCoords } : null),
    [stopCoords, cleanCode, stopName, isMetrobusOnly],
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
  // MetroBus side (#197): estimations and the stop timetable, each with its own failure, fetched in parallel with EMT's.
  const [mb, setMb] = useState(() => emptyMb(null));
  // Ticks like StationPanel's clock, so Leave now and the 2 h fill window stay current between fetches.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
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
    const intervalId = setInterval(() => {
      loadArrivals(true);
    }, EMT_CACHE_TTL_MS);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, [cleanCode, stop, hasEmt]);

  useEffect(() => {
    if (!hasMetrobus || !cleanCode) return undefined;
    let isMounted = true;
    // Each call lands on its own: the timetable can take seconds, and the live rows must not wait for it.
    const merge = (patch) => setMb((prev) => ({ ...(prev.id === cleanCode ? prev : emptyMb(cleanCode)), ...patch }));
    const load = (force = false) => {
      fetchMetrobusArrivals(cleanCode, { lines: mbLines, forceRefresh: force }).catch(() => null).then((arrivals) => {
        if (isMounted) merge({ arrivals: arrivals ?? [], estFailed: arrivals === null || Boolean(getMetrobusLastFailure(cleanCode, 'est')), estDone: true });
      });
      fetchMetrobusTimetable(cleanCode).catch(() => null).then((times) => {
        if (!isMounted) return;
        // same short name as the live rows (161A -> 161)
        merge({ times: (times ?? []).map((d) => ({ ...d, line: matchMetrobusLine(d.line, mbLines) })), timesFailed: times === null || Boolean(getMetrobusLastFailure(cleanCode, 'times')), timesDone: true });
      });
    };
    load();
    const intervalId = setInterval(() => load(true), METROBUS_CACHE_TTL_MS); // only while the board is open
    return () => { isMounted = false; clearInterval(intervalId); };
  }, [cleanCode, hasMetrobus, mbLines]);

  // Bundled timetable (#204): shows at once; the API's answer for today replaces it, and a failed call leaves it.
  const [bundle, setBundle] = useState({ id: null, times: [] });
  useEffect(() => {
    if (!hasMetrobus || !cleanCode) return undefined;
    let isMounted = true;
    loadMetrobusTimetable(mbLines)
      .then((data) => { if (isMounted) setBundle({ id: cleanCode, times: bundledMetrobusDepartures(data, cleanCode, new Date()).map((d) => ({ ...d, line: matchMetrobusLine(d.line, mbLines) })) }); })
      .catch(() => {}); // no bundle: the API call covers it
    return () => { isMounted = false; };
  }, [cleanCode, hasMetrobus, mbLines]);
  const bundled = bundle.id === cleanCode ? bundle.times : [];
  const apiTimesReady = mb.id === cleanCode && mb.timesDone && !mb.timesFailed;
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
  const emtArrivals = !hasEmt ? [] : (liveArrivals !== null) ? projectEmtArrivals(liveArrivals, now) : (handedIn || []);
  const mbArrivals = hasMetrobus && mbReady ? projectEmtArrivals(mb.arrivals, now).map((a) => ({ ...a, network: METROBUS })) : [];
  const arrivals = hasMetrobus
    ? [...emtArrivals, ...mbArrivals].sort((a, b) => dueOf(a) - dueOf(b))
    : emtArrivals;
  // Loading only while every network on this board is still waiting for its first answer.
  const isLoading = (!hasEmt || (liveArrivals === null && handedIn === null && !hasAttemptedFetch)) && (!hasMetrobus || (!mbReady && !hasBundle)); // a bundled timetable ends the wait
  const headerLines = [
    ...(hasEmt ? stopLines.map((l) => [l, 'emt']) : []),
    ...mbLines.map((l) => [l, METROBUS]),
  ];
  const emtLineIds = hasEmt ? stopLines : [];
  // Nothing loads while live rows show: no lines are handed in.
  const timetableEnded = useServiceEnded({ kind: 'bus', stopId: cleanCode, lineIds: arrivals.length ? [] : emtLineIds, now });
  if (!stop) return null;

  const displayName = stop.name || stop.stopName || t('bus.stopFallback');
  const stopCode = cleanCode ? `P-${cleanCode}` : '';

  const view = viewState.id === cleanCode ? viewState.view : 'now';
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setViewState({ id: cleanCode, view: v });
  };
  const viewPill = <ViewPill view={view} onChange={changeView} t={t} />;
  // Nothing while the first fetch for this stop is still loading.
  const emtSettled = hasEmt && liveResult.id === cleanCode;
  const emtFailed = emtSettled && liveResult.failed;
  const mbFailed = hasMetrobus && mbDone && mb.estFailed && mb.timesFailed && !hasBundle; // either call alone is covered by the other
  const settled = (!hasEmt || emtSettled) && (!hasMetrobus || mbDone);
  const emtOver = !hasEmt || timetableEnded;
  const mbOver = !hasMetrobus || (mbDone && (!mb.timesFailed || hasBundle) && metrobusServiceEnded(mbTimes, new Date(now)));
  const serviceOver = settled && emtOver && mbOver && arrivals.length === 0; // a slow live answer is not declared ended early
  // A Shared Stop is down only when both networks are; one failing leaves the other's rows useful.
  const netFailed = hasEmt && hasMetrobus ? emtFailed && mbFailed : emtFailed || mbFailed;
  const liveFailure = serviceOver ? null : netFailed ? 'fetch' : (settled && arrivals.length === 0 ? 'empty' : null);
  const fillArrivals = emtArrivals.map((a) => ({ line: a.line, destination: a.destination, seconds: dueOf(a) }));

  const mbFill = hasMetrobus && (mbDone || hasBundle)
    ? metrobusTimetableFill(mbTimes, mbArrivals, mbLines, new Date(now)).map((d) => ({ ...d, network: METROBUS }))
    : [];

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
        borderRadius: 16,
        ...(landscape
          ? {
              top: 'calc(84px + env(safe-area-inset-top, 0px))',
              right: 16,
              maxHeight: 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))',
              height: isExpanded ? 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))' : 'auto',
              width: isExpanded ? 'min(820px, 68vw)' : 'min(380px, 34vw)',
              transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }
          : {
              left: 12,
              right: 12,
              bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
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
        <div
          className="sheet-drag-handle-wrap"
          data-testid="station-drag-handle"
          data-drag-surface="true"
          style={{ padding: '6px 0 2px' }}
          onClick={journeySheet.handleClick}
          {...(journeySheet.snappable && { role: 'button', 'aria-label': t('journey.sheetToggle') })}
          {...handleProps}
        >
          <div className="sheet-drag-handle" />
        </div>
      )}

      {/* Header: stop emblem, stop name, line icons underneath, and live status */}
      <header
        className="station-panel-header"
        data-drag-surface="true"
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 12, padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)',
        }}
        {...(!landscape ? handleProps : {})}
      >
        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, flex: 1, overflow: 'hidden' }}>
          {isMetrobusOnly ? (
            <MetrobusMark
              className="bus-stop-header-emblem"
              data-testid="station-header-icon"
              aria-label={t('stationPanel.toggleExpandAria')}
              onClick={() => setIsExpanded((v) => !v)}
              title={isExpanded ? t('stationPanel.collapseView') : t('stationPanel.expandView')}
              size={20}
              fontSize="0.60rem"
              style={{ cursor: 'pointer' }}
            />
          ) : (
          <EmtMark
            // Own class (not station-header-icon) so android.css keeps the logo rectangle, not a circle.
            className="bus-stop-header-emblem"
            data-testid="station-header-icon"
            aria-label={t('stationPanel.toggleExpandAria')}
            onClick={() => setIsExpanded((v) => !v)}
            title={isExpanded ? t('stationPanel.collapseView') : t('stationPanel.expandView')}
            size={20}
            fontSize="0.60rem"
            style={{ cursor: 'pointer' }}
          />
          )}
          {hasEmt && hasMetrobus && <MetrobusMark size={20} fontSize="0.60rem" />}

          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
              <h2 style={{
                fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15,
                letterSpacing: 0,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                wordBreak: 'break-word',
                minWidth: 0, margin: 0,
              }}>
                {displayName}
              </h2>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  fontVariantNumeric: 'tabular-nums',
                  background: isMetrobusOnly ? `${METROBUS_COLOR}33` : 'rgba(214, 40, 40, 0.2)',
                  color: isMetrobusOnly ? METROBUS_COLOR : '#ff6369',
                  padding: '1px 5px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {stopCode}
              </span>
            </div>

            <div
              className="station-header-meta"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                flexWrap: 'nowrap',
                overflowX: 'auto', overflowY: 'hidden',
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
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
            style={{
              width: 32,
              height: 32,
              minWidth: 32,
              borderRadius: '50%',
              border: 'none',
              background: isExpanded ? 'var(--accent-ui)' : 'var(--bg-hover)',
              color: isExpanded ? 'var(--bg-panel-solid)' : 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>

          <button
            onClick={() => journeySheet.guard(triggerDismiss)}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
            style={{
              width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none',
              background: 'var(--bg-hover)', color: 'var(--text-primary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Departures Table */}
      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} onBack={() => { journey.close(); setIsExpanded(false); }} failure={journey.failure} onRetry={journey.retry} />
      ) : (
      <div
        ref={bodyRef}
        className="station-panel-body"
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          padding: '0 10px 8px',
        }}
      >
        {view === 'timetable' ? (
          <StationTimetable key={cleanCode} kind="bus" stopId={cleanCode} lineIds={emtLineIds} now={now} pill={viewPill} extra={extra} />
        ) : (
          <>
        <div ref={pillRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          {viewPill}
        </div>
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
          !liveFailure && <p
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
            <thead>
              <tr style={{
                fontSize: '.68rem', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-secondary)',
                position: 'sticky', top: pillHeight, background: 'var(--bg-panel-solid)', zIndex: 1,
              }}>
                <th scope="col" style={{ textAlign: 'left', padding: '4px 2px 3px 6px', fontWeight: 700 }}>{t('stationPanel.line')}</th>
                <th scope="col" style={{ textAlign: 'left', padding: '4px 6px 3px 2px', fontWeight: 700 }}>{t('stationPanel.towards')}</th>
                <th scope="col" style={{ textAlign: 'right', padding: '4px 6px 3px', fontWeight: 700 }}>{t('stationPanel.due')}</th>
              </tr>
            </thead>
            <tbody>
              {arrivals.map((a, i) => {
                const dueSec = a.dueSeconds ?? a.seconds ?? 0;
                const heat = countdownHeat(dueSec, theme);
                return (
                  <tr
                    key={i}
                    className="station-arrival-row"
                    style={{
                      borderTop: '1px solid var(--border-color)',
                      height: ROW_HEIGHT_PX,
                      cursor: onSelectLine ? 'pointer' : 'default',
                    }}
                    onClick={() => onSelectLine && onSelectLine(a.line, a.network ?? 'emt')} // #198 opens the MetroBus line view
                  >
                    <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
                      <BusBadge
                        line={a.line}
                        network={a.network}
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
                    <td
                      className="station-arrival-due"
                      style={{
                        padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap',
                        fontWeight: 700, fontSize: '1rem', fontVariantNumeric: 'tabular-nums',
                        color: heat,
                      }}
                    >
                      {dueSec <= 30 ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                          <RowLive row={a} now={now} />
                          <span
                            className={`station-arriving-dot ${a.isLive ? 'pulse' : ''}`}
                            data-testid="station-arriving-dot"
                            style={{
                              width: 7, height: 7, borderRadius: '50%',
                              background: heat, display: 'inline-block',
                            }}
                          />
                          {countdownLabel(dueSec, t('common.due'))}
                        </span>
                      ) : (
                        <>
                          <RowLive row={a} now={now} gap={5} />
                          <span className="station-arrival-num">
                            {countdownLabel(dueSec, t('common.due'))}
                          </span>
                          {countdownUnit(dueSec) && (
                            <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 2, color: 'var(--text-secondary)' }}>
                              {t(`common.${countdownUnit(dueSec)}`)}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              <TimetableFill asRows kind="bus" stopId={cleanCode} lineIds={emtLineIds} arrivals={fillArrivals} now={now} extraRows={mbFill} />
            </tbody>
          </table>
        )}
        {(!hasMetrobus || !isLoading) && arrivals.length === 0 && ( // EMT-only stops show the fill while loading, as before
          <TimetableFill kind="bus" stopId={cleanCode} lineIds={emtLineIds} arrivals={fillArrivals} now={now} extraRows={mbFill} />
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
