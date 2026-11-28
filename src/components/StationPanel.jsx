// The panel for the Station in focus: its name, whether what we are showing
// came from the API just now or is a countdown running on from memory, and the
// arrivals table.
//
// Docked right in landscape and bottom in portrait. Right, because on a held
// tablet that is where a thumb rests; bottom in portrait, because on a phone it
// is the only place a thumb reaches at all.
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { X, Radio, Database, CheckCircle2, Clock, Maximize2, Minimize2 } from 'lucide-react';
import arrivalStore, { CACHE_TTL_MS } from '../services/arrivalStore';
import { getStationFocus } from '../services/stationFocus';
import { countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { lineColor } from '../utils/lineColor';
import { LANDSCAPE_BREAKPOINT_PX } from '../utils/layout';
import { useJourneySheet } from './journey/useJourneySheet';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { getStationBusFeeders, getAllBusStops, feederFromStop } from '../data/emtData';
import ConnectingBusSection from './ConnectingBusSection';
import CompactMetroSection from './CompactMetroSection';
import { getDistance, nearbyFeatures } from '../utils/geoUtils';
import { walkingMinutes } from '../utils/walking';
import { hubDisplayName } from '../utils/hubName';
import { pickWalkSet, WALK_RADIUS_METRO_METRES, WALK_RADIUS_BUS_METRES } from '../utils/walkRadius';
import gtfsData from '../data/gtfs_expanded.json';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import { useGetMeHere } from './journey/useGetMeHere';
import { MetroMark } from './ModeMarks';
import StationTimetable, { TimetableFill, ROW_HEIGHT_PX, BADGE_PX } from './StationTimetable';

const allMetroStations = gtfsData.features.filter(f => f.geometry.type === 'Point');

// Landscape docks the panel right, portrait docks it bottom. Measured rather
// than read from an orientation media query, because a narrow landscape window
// on a desktop should get the portrait treatment too.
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

// Portrait expanded sheet: bottom edge is 12px + bottom inset, so its top edge
// is 100dvh - 12 - bottom - height. Subtracting both insets plus 84px keeps that
// top at (top inset + 72px), just below the top bar row (12px offset, ~52px
// tall, 8px gap), including Dynamic Island devices.
// Collapsed split-view sheet sits 8px lower than the default 12px gap.
// #107: the collapsed multimodal body uses one height on every tab so switching never resizes the sheet.
export const MULTIMODAL_BODY_HEIGHT = 'min(50dvh, 400px)';

/** Collapsed-sheet geometry for a multimodal tab (identical across All/Metro/EMT). */
export function multimodalSheetGeometry(_tab, isExpanded) {
  return {
    bottom: isExpanded ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : SPLIT_SHEET_BOTTOM,
    bodyHeight: isExpanded ? '100%' : MULTIMODAL_BODY_HEIGHT,
  };
}

// #111: split-view horizontal spacing. Was gap 10 + side padding 10 + metro padR 6 + bus padL 6 (23px dead strip). The divider is the
// metro column's borderRight, so 10 px padding each side matches the 10 px gap between two bus cards.
export const SPLIT_LAYOUT = { columns: '1fr 1.25fr', gap: 0, sidePadding: 6, metroPadRight: 10, busPadLeft: 10 };

export const SPLIT_SHEET_BOTTOM = 'calc(4px + env(safe-area-inset-bottom, 0px))';
export const COLLAPSED_SHEET_HEIGHT = 'calc(min(50dvh, 400px) + 60px)';
export const EXPANDED_SHEET_HEIGHT =
  'min(82dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 84px))';

const PILL_BUTTON_PADDING = '7px 0';

// Now | Timetable switch under the header of a single-station panel.
export const ViewPill = ({ view, onChange, t }) => (
  <div
    role="tablist"
    aria-label={t('stationPanel.viewAria')}
    style={{
      display: 'flex', padding: 3, margin: '10px 0 6px', borderRadius: 999,
      background: 'var(--bg-hover)', border: '1px solid var(--border-color)',
    }}
  >
    {[['now', 'stationPanel.tabNow'], ['timetable', 'stationPanel.tabTimetable']].map(([id, key]) => (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={view === id}
        onClick={(e) => { e.stopPropagation(); onChange(id); }}
        style={{
          flex: 1, padding: PILL_BUTTON_PADDING, borderRadius: 999, border: 'none', cursor: 'pointer',
          fontWeight: 700, fontSize: '.86rem', fontFamily: 'inherit',
          background: view === id ? 'var(--surface-selected)' : 'transparent',
          color: view === id ? 'var(--accent-ui)' : 'var(--text-secondary)',
        }}
      >
        {t(key)}
      </button>
    ))}
  </div>
);

// One banner for both live failures, replacing the plain fetch-error line on the Now tab.
export const LiveFailureBanner = ({ kind, detail, onOpen, t, emptyKey = 'stationPanel.liveFailEmpty' }) => (
  <div role="status" style={{
    margin: '8px 0', padding: '8px 10px', borderRadius: 8,
    background: 'rgba(255,152,0,.14)', color: '#ffb74d', fontSize: '.72rem', lineHeight: 1.35,
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
      <span>{kind === 'fetch' ? t('stationPanel.liveFailFetch') : t(emptyKey)}</span>
      <button
        type="button"
        onClick={onOpen}
        style={{
          flexShrink: 0, padding: '4px 8px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
          fontSize: '.76rem', fontWeight: 700, color: 'inherit', background: 'transparent',
          border: '1px solid rgba(255,152,0,.4)', whiteSpace: 'nowrap',
        }}
      >
        {t('stationPanel.ttOpen')}
      </button>
    </div>
    {detail && <div style={{ opacity: 0.8, marginTop: 2 }}>{detail}</div>}
  </div>
);

const StationPanel = ({
  station,
  theme,
  onClose,
  onSelectFeederStop,
  onSelectStation,
  userLocation,
  isPin,
  getFix,
  liveFixChannel,
  onJourneyOverlayChange,
  onJourneyOpenChange,
}) => {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const landscape = useIsLandscape();
  const [activeTab, setActiveTab] = useState('split');
  const [isExpanded, setIsExpanded] = useState(false);
  const wasExpanded = useRef(false); // size before Timetable opened
  // Always opens on Now and resets when the station changes: the choice is keyed to the station, not persisted.
  const [viewState, setViewState] = useState({ id: null, view: 'now' });
  // Switching Now/Timetable shows a new list: start at the top so the pill stays in view.
  const bodyRef = useRef(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [viewState]);
  // The pill sticks on the Now tab like on Timetable; the table header sticks just below it.
  const pillRef = useRef(null);
  const [pillHeight, setPillHeight] = useState(0);
  useEffect(() => {
    const el = pillRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setPillHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewState]);
  // Outcome of the last live fetch for this station. The arrival store drops an empty or failed
  // result from its cache view, so the panel keeps what its own fetch returned to tell "failed" from "no trains".
  const [liveResult, setLiveResult] = useState({ id: null, error: null });

  const isPinPlace = isPin !== undefined
    ? isPin
    : Boolean(
        station?.isPin ||
        station?.properties?.isPin ||
        station?.properties?.name === 'Map Ping' ||
        station?.properties?.name === "Where you're at"
      );

  const journeySheet = useJourneySheet({ landscape, onOverlayChange: onJourneyOverlayChange });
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
    enabled: Boolean(station),
    landscape,
    threshold: 70,
  });

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const userCoords = userLocation?.coordinates;
  const stationCoords = station?.geometry?.coordinates;
  const journeyName = station ? hubDisplayName(station.properties?.name, t) : '';
  const journeyDestination = useMemo(
    () => (stationCoords ? { kind: isPinPlace ? 'pin' : 'station', id: isPinPlace ? undefined : station.properties?.stop_id, name: journeyName, coordinates: stationCoords } : null),
    [stationCoords, isPinPlace, station, journeyName],
  );
  const journey = useGetMeHere(station?.properties?.name, userLocation, getFix);
  const journeyIsOpen = journey.open;
  useEffect(() => {
    onJourneyOpenChange?.(journeyIsOpen);
    return () => onJourneyOpenChange?.(false);
  }, [journeyIsOpen, onJourneyOpenChange]);
  const anchorCoords = userCoords || stationCoords;
  const metroWalkMeters = (userCoords && stationCoords) ? Math.round(getDistance(userCoords, stationCoords)) : undefined;
  const metroWalkMin = metroWalkMeters !== undefined ? walkingMinutes(metroWalkMeters) : undefined;

  // Other Metro stations within the walk radius of this station/anchor:
  const nearbyMetro = useMemo(() => {
    if (!anchorCoords) return [];
    const stationName = station?.properties?.name;
    return nearbyFeatures(allMetroStations, anchorCoords, WALK_RADIUS_METRO_METRES)
      .filter((m) => m.feature.properties.name !== stationName)
      .slice(0, 8);
  }, [anchorCoords, station?.properties?.name]);

  const nearbyMetroWithFocus = useMemo(() => {
    return nearbyMetro.map((m) => {
      const mFocus = getStationFocus(m.feature.properties, now);
      return {
        ...m,
        focus: mFocus,
        arrivals: mFocus.arrivals || [],
        lines: m.feature.properties.lines || mFocus.servedLines || [],
      };
    });
  }, [nearbyMetro, now]);

  const stationNameForFeeders = station?.properties?.name || station?.name || '';
  const isMapPing = Boolean(userLocation?.isMapClick) || stationNameForFeeders === 'Map Ping';
  const feeders = useMemo(() => {
    if (!station) return [];
    return anchorCoords
      ? pickWalkSet(getAllBusStops(), anchorCoords, {
          getCoords: (stop) => stop.coordinates,
          getKey: (stop) => String(stop.stopCode || stop.code || ''),
          radiusMetres: WALK_RADIUS_BUS_METRES,
          allowFallback: !isMapPing,
        }).items.map(({ item: stop, distance }) => feederFromStop(stop, distance))
      : getStationBusFeeders(stationNameForFeeders, stationCoords);
  }, [station, anchorCoords, isMapPing, stationNameForFeeders, stationCoords]);

  // getStationFocus only ever reads arrivalStore's cache — it has to, since it
  // also runs inside MapView's floating node every second and must not fire a
  // network request from there. Something has to be the one place that
  // actually asks the API for the Station just clicked, or any Station
  // outside the Strategic Hubs and Major Stations stays "confirmed never
  // fetched" forever, however live its real trains are. That's this effect.
  useEffect(() => {
    if (!station) return undefined;
    let active = true;
    const fetchArrivals = () => {
      if (station.properties) {
        const id = station.properties.name;
        arrivalStore.getStationArrivals(station.properties).then(
          (res) => { if (active) setLiveResult({ id, error: res?.fetchError || null }); },
          () => { if (active) setLiveResult({ id, error: 'arrivals.errors.unavailable' }); },
        );
      }
      if (nearbyMetro && nearbyMetro.length > 0) {
        nearbyMetro.forEach((m) => {
          if (m.feature?.properties) {
            arrivalStore.getStationArrivals(m.feature.properties);
          }
        });
      }
    };
    fetchArrivals();
    const id = setInterval(fetchArrivals, CACHE_TTL_MS + 1000);
    return () => { active = false; clearInterval(id); };
  }, [station, nearbyMetro]);

  useEffect(() => {
    if (!station) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        e.stopPropagation();
        triggerDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [station, triggerDismiss]);

  if (!station) return null;

  const focus = getStationFocus(station.properties, now);
  const shownName = hubDisplayName(focus.name, t);
  // The arrival store reports why a list is stale as a dictionary key; show it in the viewer's language.
  const fetchErrorText = focus.fetchError && focus.fetchError.startsWith('arrivals.errors.') ? t(focus.fetchError) : focus.fetchError;
  const unheardLabel = focus.secondsUnheard === null
    ? t('stationPanel.neverFetched')
    : focus.secondsUnheard < 60
      ? t('stationPanel.justNow')
      : t('stationPanel.minAgo', { min: Math.round(focus.secondsUnheard / 60) });

  const stationLines = focus.servedLines || [];
  const stationId = station.properties?.name;
  const view = viewState.id === stationId ? viewState.view : 'now';
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setViewState({ id: stationId, view: v });
  };
  const viewPill = <ViewPill view={view} onChange={changeView} t={t} />;
  // Fetch failed, or fetch OK but nothing is due. Until the first fetch settles the station is loading, not failing.
  const settled = liveResult.id === stationId;
  const liveError = focus.fetchError || (settled ? liveResult.error : null);
  const liveFailure = liveError ? 'fetch' : (settled && focus.arrivals.length === 0 ? 'empty' : null);

  const _totalBusLines = feeders.reduce((acc, f) => acc + (f.lines?.length || 0), 0);
  const metroStopsCount = (focus.name === 'Map Ping' || focus.name === "Where you're at") ? nearbyMetro.length : (1 + nearbyMetro.length);
  const busStopsCount = feeders.length;
  const allStopsCount = metroStopsCount + busStopsCount;
  const isMultimodal = Boolean(isPinPlace);

  const renderMultimodalTabs = (isHeaderRow = false) => (
    <nav
      className="station-multimodal-tabs"
      aria-label={t('stationPanel.tabsAria')}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        overflowX: 'auto', overflowY: 'hidden',
        scrollbarWidth: 'none',
        minWidth: 0,
        ...(isHeaderRow
          ? { flex: 1 }
          : { padding: '8px 14px', borderBottom: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.12)' }),
      }}
    >
      {/* Tab 1: All */}
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'split'}
        onClick={() => setActiveTab('split')}
        title={t('stationPanel.tabAllTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 8,
          border: '1px solid var(--border-color)',
          background: activeTab === 'split' ? 'var(--surface-selected)' : 'transparent',
          color: activeTab === 'split' ? 'var(--accent-ui)' : 'var(--text-secondary)',
          fontWeight: 600,
          fontSize: '.84rem',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          boxShadow: 'none',
          transition: 'background-color 0.15s ease, color 0.15s ease',
        }}
      >
        <span>{t('common.all')}</span>
        <span
          style={{
            fontSize: '.72rem',
            opacity: 0.9,
            background: 'var(--bg-hover)',
            padding: '1.5px 6px',
            borderRadius: 5,
          }}
        >
          {allStopsCount}
        </span>
      </button>

      {/* Tab 2: Metro Trains */}
      <button
        type="button"
        role="tab"
        aria-label={t('stationPanel.tabMetroAria')}
        aria-selected={activeTab === 'metro'}
        onClick={() => setActiveTab('metro')}
        title={t('stationPanel.tabMetroTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 8,
          border: '1px solid var(--border-color)',
          background: activeTab === 'metro' ? 'var(--surface-selected)' : 'transparent',
          color: 'var(--text-primary)',
          fontWeight: 600,
          fontSize: '.84rem',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          boxShadow: 'none',
          transition: 'background-color 0.15s ease, color 0.15s ease',
        }}
      >
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: activeTab === 'metro' ? '#ffffff' : '#E2001A',
            color: activeTab === 'metro' ? '#E2001A' : '#ffffff',
            fontSize: '0.56rem',
            fontWeight: 900,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            lineHeight: 1,
            fontFamily: 'var(--font-ui)',
          }}
        >
          m
        </span>
        <span
          style={{
            fontSize: '.72rem',
            opacity: 0.9,
            background: 'var(--bg-hover)',
            padding: '1.5px 6px',
            borderRadius: 5,
          }}
        >
          {metroStopsCount}
        </span>
      </button>

      {/* Tab 3: EMT Bus */}
      <button
        type="button"
        role="tab"
        aria-label={t('stationPanel.tabBusAria')}
        aria-selected={activeTab === 'bus'}
        onClick={() => setActiveTab('bus')}
        title={t('stationPanel.tabBusTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 8,
          border: '1px solid var(--border-color)',
          background: activeTab === 'bus' ? 'var(--surface-selected)' : 'transparent',
          color: 'var(--text-primary)',
          fontWeight: 600,
          fontSize: '.84rem',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          boxShadow: 'none',
          transition: 'background-color 0.15s ease, color 0.15s ease',
        }}
      >
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 900,
            background: '#D62828',
            color: '#ffffff',
            padding: '1.5px 4px',
            borderRadius: 3,
            letterSpacing: '0.04em',
            lineHeight: 1,
          }}
        >
          EMT
        </span>
        <span
          style={{
            fontSize: '.72rem',
            opacity: 0.9,
            background: 'var(--bg-hover)',
            padding: '1.5px 6px',
            borderRadius: 5,
          }}
        >
          {busStopsCount}
        </span>
      </button>
    </nav>
  );

  return (
    <>
      <aside
        ref={cardRef}
        className="glass-panel station-panel"
        data-dismissing={isDismissing ? 'true' : 'false'}
        data-dragging={isDragging ? 'true' : 'false'}
        {...handleProps}
        aria-label={shownName}
        data-landscape={landscape ? 'true' : 'false'}
      style={{
        position: 'absolute',
        zIndex: 30,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        borderRadius: 16,
        ...(landscape
          // top clears the search bar's own row (its container sits at
          // top:20, height ~52px) — starting level with it let the panel's
          // z-index paint over the theme and dashboard-mode buttons, making
          // them unclickable while a station was focused.
          ? {
              top: 84,
              right: 16,
              maxHeight: isExpanded ? 'calc(100dvh - 40px)' : 'calc(100dvh - 100px)',
              height: isExpanded ? 'calc(100dvh - 100px)' : 'auto',
              width: isExpanded
                ? 'min(820px, 68vw)'
                : (isMultimodal && activeTab === 'split') ? 'min(680px, 55vw)' : 'min(380px, 34vw)',
              transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }
          : {
              left: 12,
              right: 12,
              bottom: isMultimodal
                ? SPLIT_SHEET_BOTTOM
                : 'calc(12px + env(safe-area-inset-bottom, 0px))',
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
          {...(journeySheet.trip && { role: 'button', 'aria-label': t('journey.sheetToggle') })}
        >
          <div className="sheet-drag-handle" />
        </div>
      )}

      {/* Header: when isPinPlace, tabs + actions in a single compact row; otherwise station name & lines + actions */}
      <header
        className="station-panel-header"
        data-drag-surface="true"
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 12, padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)',
        }}
      >
        {isPinPlace ? (
          renderMultimodalTabs(true)
        ) : (
          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, flex: 1, overflow: 'hidden' }}>
            <MetroMark
              className="station-header-icon"
              data-testid="station-header-icon"
              aria-label={t('stationPanel.toggleExpandAria')}
              onClick={() => setIsExpanded((v) => !v)}
              title={isExpanded ? t('stationPanel.collapseView') : t('stationPanel.expandView')}
              size={34}
              fontSize="1.02rem"
              style={{ cursor: 'pointer' }}
            />

            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                <h2 style={{
                  fontSize: '1.14rem', fontWeight: 600, lineHeight: 1.15,
                  letterSpacing: 0,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                  minWidth: 0, margin: 0,
                }}>
                  {shownName}
                </h2>
                {metroWalkMin !== undefined && (
                  <span
                    title={t('common.minWalk', { min: metroWalkMin })}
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
                    · 🚶 {metroWalkMin} min
                  </span>
                )}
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
                {stationLines.map((lineId) => (
                  <span
                    key={lineId}
                    className="station-header-line-badge"
                    style={{
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      minWidth: 20, height: 20, padding: '0 5px', borderRadius: 5,
                      background: lineColor(lineId), color: '#fff',
                      fontSize: '.72rem', fontWeight: 900, lineHeight: 1,
                    }}
                  >
                    {lineId}
                  </span>
                ))}

                {/* Live API vs memory status */}
                <span
                  className="station-status-badge"
                  title={focus.isFresh ? t('stationPanel.live') : t('stationPanel.memory')}
                  aria-label={focus.isFresh ? t('stationPanel.live') : t('stationPanel.memory')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    width: 20, height: 20, borderRadius: '50%',
                    color: focus.isFresh ? '#4CAF50' : '#00B4D8',
                    background: focus.isFresh ? 'rgba(76,175,80,.15)' : 'rgba(0,180,216,.15)',
                    marginLeft: stationLines.length > 0 ? 2 : 0,
                  }}
                >
                  {focus.isFresh
                    ? <Radio size={11} className="pulse" />
                    : <Database size={11} />}
                </span>
                <span
                  className="station-confirmed-badge"
                  title={t('stationPanel.confirmedStatus', { time: unheardLabel })}
                  aria-label={t('stationPanel.confirmedStatus', { time: unheardLabel })}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 20, height: 20,
                    color: focus.secondsUnheard !== null && focus.secondsUnheard < 60 ? '#4CAF50' : 'var(--text-secondary)',
                    flexShrink: 0,
                  }}
                >
                  {focus.secondsUnheard !== null && focus.secondsUnheard < 60
                    ? <CheckCircle2 size={12} />
                    : <Clock size={12} />}
                </span>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {station.properties?.name !== "Where you're at" && journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { setIsExpanded(true); if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded((v) => !v);
            }}
            className="station-panel-expand"
            aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
            title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
            style={{
              width: 32,
              height: 32,
              minWidth: 32,
              borderRadius: '50%',
              border: 'none',
              background: isExpanded ? 'rgba(255, 209, 0, 0.22)' : 'var(--bg-hover)',
              color: isExpanded ? '#FFD100' : 'var(--text-primary)',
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
            onClick={triggerDismiss}
            className="station-panel-close"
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

      {/* Body Container */}
      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} onBack={journey.close} failure={journey.failure} onRetry={journey.retry} />
      ) : isMultimodal ? (
        <div style={{ position: 'relative', overflow: 'hidden', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {focus.fetchError && (
            <div role="status" style={{
              margin: '6px 10px', padding: '6px 10px', borderRadius: 8,
              background: 'rgba(255,152,0,.14)', color: '#ffb74d', fontSize: '.72rem', lineHeight: 1.35,
            }}>
              {fetchErrorText}
            </div>
          )}

          {/* #107: one grid, one instance of each section. Tabs only toggle column visibility
              and per-tab props, so a tab switch never unmounts/remounts the sections (no cold
              placeholder flash, no extra fetches). */}
          <div
            className="multimodal-dual-scroll-container"
            style={{
              display: 'grid',
              gridTemplateColumns: activeTab === 'split' ? SPLIT_LAYOUT.columns : '1fr',
              gap: activeTab === 'split' ? SPLIT_LAYOUT.gap : 0,
              flex: '1 1 auto',
              minHeight: 0,
              height: '100%',
              padding: activeTab === 'split' ? `8px ${SPLIT_LAYOUT.sidePadding}px` : 0,
              overflow: 'hidden',
            }}
          >
            <div
              className="independent-metro-scroll"
              style={{
                display: activeTab === 'bus' ? 'none' : 'block',
                height: '100%',
                minWidth: 0, // a 1fr column may shrink below its content: the cards wrap, nothing clips the sheet
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                ...(activeTab === 'split'
                  ? { paddingRight: SPLIT_LAYOUT.metroPadRight, borderRight: '1px solid var(--border-color, rgba(255,255,255,0.08))' }
                  : { padding: '8px 12px 10px' }),
              }}
            >
              <CompactMetroSection
                arrivals={focus.arrivals}
                stationName={focus.name}
                theme={theme}
                unheardLabel={unheardLabel}
                isLive={focus.isLive}
                walkMetres={metroWalkMeters}
                walkMin={metroWalkMin}
                nearbyMetro={nearbyMetroWithFocus}
                showDistance={activeTab !== 'split'}
                compact={activeTab === 'split'}
                onSelectStation={onSelectStation}
                isPinMode={isMultimodal}
              />
            </div>

            <div
              className="independent-bus-scroll"
              style={{
                display: activeTab === 'metro' ? 'none' : 'block',
                height: '100%',
                minWidth: 0, // a 1fr column may shrink below its content: the cards wrap, nothing clips the sheet
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                ...(activeTab === 'split' ? { paddingLeft: SPLIT_LAYOUT.busPadLeft } : { padding: '8px 12px 10px' }),
              }}
            >
              <ConnectingBusSection
                stationName={focus.name}
                stationCoords={station.geometry?.coordinates}
                feeders={feeders}
                theme={theme}
                showDistance={activeTab !== 'split'}
                compact={activeTab === 'split'}
                active={activeTab !== 'metro'}
                onSelectFeederStop={onSelectFeederStop}
              />
            </div>
          </div>
        </div>
      ) : (
        /* Baseline view for other variants and existing tests */
        <div
          ref={bodyRef}
          className="station-panel-body"
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            height: '100%',
            overflowY: 'auto',
            padding: '0 10px 8px',
          }}
        >
          {view === 'timetable' ? (
            <StationTimetable
              key={station.properties?.name}
              stationProps={station.properties}
              lineIds={stationLines}
              now={now}
              pill={viewPill}
            />
          ) : (
            <>
              <div ref={pillRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
                {viewPill}
              </div>
              {liveFailure && (
                <LiveFailureBanner
                  kind={liveFailure}
                  detail={liveError ? (liveError.startsWith('arrivals.errors.') ? t(liveError) : liveError) : null}
                  onOpen={() => changeView('timetable')}
                  t={t}
                />
              )}
              {focus.arrivals.length === 0 ? (
                !liveFailure && (
                  <p style={{ padding: 16, textAlign: 'center', fontSize: '.8rem', color: 'var(--text-secondary)' }}>
                    {t('stationPanel.noLiveTrains')}
                  </p>
                )
              ) : (
                <table className="station-arrivals-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
                  <caption className="visually-hidden">{t('stationPanel.laterArrivalsCaption', { station: shownName })}</caption>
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
                    {focus.arrivals.map((a, i) => (
                      <tr key={i} className="station-arrival-row" style={{ borderTop: '1px solid var(--border-color)', height: ROW_HEIGHT_PX }}>
                        <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
                          <span
                            className="station-line-badge"
                            style={{
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              minWidth: BADGE_PX, height: BADGE_PX, padding: '0 6px', borderRadius: 8,
                              background: lineColor(a.line), color: '#fff',
                              fontSize: '.95rem', fontWeight: 800, lineHeight: 1,
                            }}
                          >
                            {a.line}
                          </span>
                        </td>
                        <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
                          <div style={{
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            fontWeight: 600, fontSize: '1.08rem', color: 'var(--text-primary)',
                          }}>
                            {a.destination}
                          </div>
                        </td>
                        <td
                          className="station-arrival-due"
                          style={{
                            padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap',
                            fontWeight: 800, fontSize: '1.08rem', fontVariantNumeric: 'tabular-nums',
                            color: countdownHeat(a.seconds, theme),
                          }}
                        >
                          {a.seconds <= 30 ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                              <span
                                className="station-arriving-dot pulse"
                                data-testid="station-arriving-dot"
                                style={{
                                  width: 7, height: 7, borderRadius: '50%',
                                  background: countdownHeat(a.seconds, theme), display: 'inline-block',
                                }}
                              />
                              {countdownLabel(a.seconds, t('common.due'))}
                            </span>
                          ) : (
                            <>
                              <span className="station-arrival-num">{countdownLabel(a.seconds, t('common.due'))}</span>
                              {countdownUnit(a.seconds) && (
                                <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 2, color: 'var(--text-secondary)' }}>
                                  {t(`common.${countdownUnit(a.seconds)}`)}
                                </span>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                    <TimetableFill asRows stationProps={station.properties} lineIds={stationLines} arrivals={focus.arrivals} now={now} />
                  </tbody>
                </table>
              )}
              {focus.arrivals.length === 0 && (
                <TimetableFill stationProps={station.properties} lineIds={stationLines} arrivals={focus.arrivals} now={now} />
              )}
            </>
          )}
        </div>
      )}

    </aside>
  </>
);
};

export default StationPanel;
