// The panel for the Station in focus: its name, whether what we are showing
// came from the API just now or is a countdown running on from memory, and the
// arrivals table.
//
// Docked right in landscape and bottom in portrait. Right, because on a held
// tablet that is where a thumb rests; bottom in portrait, because on a phone it
// is the only place a thumb reaches at all.
import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { X, Maximize2, Minimize2, Plane } from 'lucide-react';
import arrivalStore, { ARRIVAL_CHECK_MS } from '../services/arrivalStore';
import { getStationFocus } from '../services/stationFocus';
import { clockAt, countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { lineColor } from '../utils/lineColor';
import { sidePanelStyle, BOTTOM_SHEET_STYLE } from '../utils/layout';
import { useWindowLayout } from '../utils/useWindowLayout';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { getStationBusFeeders, getAllBusStops, feederFromStop } from '../data/emtData';
import { useMetrobus } from '../data/useMetrobus';
import { mergeMetrobusStops } from '../data/metrobusData';
import { isMetrobus } from '../services/journeyPlanner/legMode';
import { warmNetwork } from '../services/journeyPlanner';
import { feedersForNetwork } from '../utils/feedersForNetwork';
import { lazyPart } from './lazyPart';
import LoadFailed from './LoadFailed';
import SheetHandle, { keepTap } from './SheetHandle';
import ConnectingBusSection from './ConnectingBusSection';
import CompactMetroSection from './CompactMetroSection';
const RenfeConnectingTrains = lazyPart(() => import('./RenfeConnectingTrains'), (p) => <LoadFailed {...p} textKey="loadFailed.part" style={{ padding: 12 }} />);
import { getDistance, nearbyFeatures } from '../utils/geoUtils';
import { walkingMinutes } from '../utils/walking';
import { hubDisplayName } from '../utils/hubName';
import { pickWalkSet, WALK_RADIUS_METRO_METRES, WALK_RADIUS_BUS_METRES } from '../utils/walkRadius';
import gtfsData from '../data/gtfs_expanded.json';
import GetMeHereButton from './journey/GetMeHereButton';
import RowLive from './RowLive';
import WaveDots from './WaveDots';
import JourneyUI from './journey/JourneyUI';
import { reportUsage } from '../utils/telemetry';
import { isHubStation } from '../utils/returnContext';
import { useGetMeHere } from './journey/useGetMeHere';
import { MetroMark, MetrobusMark, RenfeMark, WalkMark } from './ModeMarks';
import { renfeStationsNear } from '../utils/renfeStationsNear';
import { visibleInterval } from '../utils/visibleInterval';
import StationTimetable, { TimetableFill, useServiceEnded, useLiveNotices, ROW_HEIGHT_PX, BADGE_PX } from './StationTimetable';
import { useNoticeBlock } from './noticeParts';
import { SwitchRow } from './NoticeLine';
import LineMark, { marked } from './LineMark';
import { lineMarks, withRowLines, withStopNotices } from '../utils/operatorNotices';
import { useStopNotices, useTodayNotices } from '../services/useServiceStatus';

const WARM_QUIET_MS = 3000; // nobody touched the screen for this long: no second Station or map move is competing for the line

const allMetroStations = gtfsData.features.filter(f => f.geometry.type === 'Point');

// #111: split-view horizontal spacing. Was gap 10 + side padding 10 + metro padR 6 + bus padL 6 (23px dead strip). The divider is the
// metro column's borderRight, so 10 px padding each side matches the 10 px gap between two bus cards.
export const SPLIT_LAYOUT = { columns: '1fr 1.25fr', gap: 0, sidePadding: 6, metroPadRight: 10, busPadLeft: 10 };

// Portrait sheets stand on the screen edge (BOTTOM_SHEET_STYLE), and both heights grow by --sheet-gap (12px + bottom
// inset, index.css), so the top edge stays at 100dvh - height, where the floating card had it. Subtracting both insets
// plus 96px keeps the expanded top at (top inset + 84px), just below the top bar row (22px offset, up to 12px more
// under an inset, 42px tall, 8px gap), including Dynamic Island devices.
export const COLLAPSED_SHEET_HEIGHT = 'calc(min(50dvh, 400px) + 60px + var(--sheet-gap))';
export const EXPANDED_SHEET_HEIGHT =
  'calc(min(82dvh, 100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 96px) - var(--sheet-top-extra, 0px) + var(--sheet-gap))';

// Now | Timetable switch under the header of a single-station panel; the Flight Board and the Renfe boards pass their own tabs.
// A compact switch, 34 px high with a 48 px hit area (more above, where the margin is). Two tabs are equal halves as wide as the longer word.
// Three tabs (#542) are as wide as their words and share the free width of their row (BoardSearch.css); they may take a second line (large Font sizes on a small phone).
const NOW_TIMETABLE = [['now', 'stationPanel.tabNow'], ['timetable', 'stationPanel.tabTimetable']];
export const ViewPill = ({ view, onChange, t, tabs = NOW_TIMETABLE, label = 'stationPanel.viewAria' }) => {
  const wraps = tabs.length > 2;
  return (
    <div
      role="tablist"
      aria-label={t(label)}
      style={{
        // The 22 px between two lines of three tabs keep their touch areas apart.
        ...(wraps ? { display: 'flex', flexWrap: 'wrap', rowGap: 22, margin: '10px 0 6px' } : { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr', margin: '10px auto 6px' }),
        width: 'fit-content', maxWidth: '100%',
        padding: 3,
        borderRadius: wraps ? 'var(--radius-control-wrap)' : 'var(--radius-control)',
        background: 'var(--bg-hover)', border: '1px solid var(--border-color)',
      }}
    >
      {tabs.map(([id, key]) => (
        <button
          key={id}
          className="pressable hit-area"
          type="button"
          role="tab"
          aria-selected={view === id}
          onClick={(e) => { e.stopPropagation(); onChange(id); }}
          style={{
            minHeight: 26, padding: '2px 10px', '--hit-t': '-13px', '--hit-b': '-9px', '--hit-l': '0px', '--hit-r': '0px', borderRadius: 'var(--radius-control)', border: 'none', cursor: 'pointer',
            fontWeight: 700, fontSize: '.86rem', fontFamily: 'inherit',
            background: view === id ? 'var(--accent-ui)' : 'transparent',
            color: view === id ? 'var(--bg-panel-solid)' : 'var(--text-primary)',
          }}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
};

// One banner for both live failures, replacing the plain fetch-error line on the Now tab.
export const LiveFailureBanner = ({ kind, detail, onOpen, t, emptyKey = 'stationPanel.liveFailEmpty' }) => (
  <div role="status" style={{
    margin: '8px 0', padding: '8px 10px', borderRadius: 12,
    background: 'rgba(255,152,0,.14)', color: 'var(--status-change-text)', fontSize: '.72rem', lineHeight: 1.35,
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
      <span>{kind === 'fetch' ? t('stationPanel.liveFailFetch') : t(emptyKey)}</span>
      <button
        type="button"
        onClick={onOpen}
        style={{
          flexShrink: 0, padding: '4px 12px', borderRadius: 'var(--radius-control)', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: '.76rem', fontWeight: 700, color: 'inherit', background: 'transparent',
          border: '1px solid rgba(255,152,0,.4)', whiteSpace: 'nowrap',
        }}
      >
        {t('stationPanel.ttOpen')}
      </button>
    </div>
    {detail && <div style={{ marginTop: 2 }}>{detail}</div>}
  </div>
);

const StationPanel = ({
  station,
  theme,
  onClose,
  onSelectFeederStop,
  onSelectStation,
  onSelectRenfeStation,
  onOpenFlights,
  userLocation,
  isPin,
  getFix,
  liveFixChannel,
  onJourneyOverlayChange,
  onJourneyOpenChange,
}) => {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const { landscape, sideways } = useWindowLayout();
  // "Where you're at" side by side: each column clears the home indicator itself. A Side Panel has the grid's padding.
  const columnEnd = landscape ? 0 : 'calc(8px + var(--sheet-end, 0px))';
  const [activeTab, setActiveTab] = useState('split');
  const renfeCoords = station?.geometry?.coordinates;
  const hasRenfe = useMemo(() => (renfeCoords ? renfeStationsNear(renfeCoords).length > 0 : false), [renfeCoords]);
  // The GPS hub keeps its key while the viewer walks: leaving Renfe range drops a Train tab that no longer shows.
  useEffect(() => { if (activeTab === 'train' && !hasRenfe) setActiveTab('split'); }, [activeTab, hasRenfe]);
  const [isExpanded, setIsExpanded] = useState(false);
  // A sideways phone's panel has one size: the mark is then no expand button.
  const expandMark = sideways ? {} : { 'aria-label': t('stationPanel.toggleExpandAria'), onClick: () => setIsExpanded((v) => !v), title: isExpanded ? t('stationPanel.collapseView') : t('stationPanel.expandView'), style: { cursor: 'pointer' } };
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
  const [noTrains, setNoTrains] = useState({}); // nearby stations (by name) whose last answer had no train, or failed; the others still wait for one

  const isPinPlace = isPin !== undefined
    ? isPin
    : Boolean(
        station?.isPin ||
        station?.properties?.isPin ||
        station?.properties?.name === 'Map Ping' ||
        station?.properties?.name === "Where you're at"
      );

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
    enabled: Boolean(station),
    landscape,
    threshold: 70,
  });

  useEffect(() => {
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, []);

  const userCoords = userLocation?.coordinates;
  const stationCoords = station?.geometry?.coordinates;
  const journeyName = station ? (station.properties?.label || hubDisplayName(station.properties?.name, t)) : '';
  const journeyDestination = useMemo(
    () => (stationCoords ? { kind: isPinPlace ? 'pin' : 'station', id: isPinPlace ? undefined : station.properties?.stop_id, name: journeyName, coordinates: stationCoords } : null),
    [stationCoords, isPinPlace, station, journeyName],
  );
  const journey = useGetMeHere(station?.properties?.name, userLocation, getFix);
  const journeyStartRef = useRef(journey.start); // the effect below reads the latest start; its identity changes with the location
  journeyStartRef.current = journey.start;
  // A station picked with Nav opens its journey once per pick, not on every rerender.
  useEffect(() => { if (station?.navigate) journeyStartRef.current(); }, [station]);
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
        waiting: !noTrains[m.feature.properties.name],
      };
    });
  }, [nearbyMetro, now, noTrains]);

  const stationNameForFeeders = station?.properties?.name || station?.name || '';
  const isMapPing = Boolean(userLocation?.isMapClick) || stationNameForFeeders === 'Map Ping';
  const metrobus = useMetrobus();
  const busStops = useMemo(() => mergeMetrobusStops(getAllBusStops(), metrobus?.split), [metrobus]);
  const feeders = useMemo(() => {
    if (!station) return [];
    return anchorCoords
      ? pickWalkSet(busStops, anchorCoords, {
          getCoords: (stop) => stop.coordinates,
          getKey: (stop) => String(stop.stopCode || stop.code || ''),
          radiusMetres: WALK_RADIUS_BUS_METRES,
          allowFallback: !isMapPing,
        }).items.map(({ item: stop, distance }) => feederFromStop(stop, distance))
      : getStationBusFeeders(stationNameForFeeders, stationCoords);
  }, [station, anchorCoords, isMapPing, stationNameForFeeders, stationCoords, busStops]);

  // One list per network tab (#235), memoised so the fetch effect keeps a stable key. A Shared Stop is
  // rebuilt as a MetroBus stop on its tab, so a tap hands the original stop back and opens the same board.
  const emtFeeders = useMemo(() => feedersForNetwork(feeders, 'emt'), [feeders]);
  const metrobusFeeders = useMemo(() => feedersForNetwork(feeders, 'metrobus'), [feeders]);
  const hasMetrobus = metrobusFeeders.length > 0;
  useEffect(() => { if (activeTab === 'metrobus' && !hasMetrobus) setActiveTab('split'); }, [activeTab, hasMetrobus]);
  // Which bus network each tab shows; also the remount key, so a tab never reuses another network's rows.
  const tabNetwork = { split: 'all', bus: 'emt', metrobus: 'metrobus' }[activeTab]; // undefined: no bus list on this tab
  const feedersByNetwork = { all: feeders, emt: emtFeeders, metrobus: metrobusFeeders };
  // Hand back the stop as the all-networks list holds it: same code and network, except that a Shared Stop the MetroBus tab rebuilt matches its EMT original.
  const selectOriginalFeeder = useCallback((stop) => onSelectFeederStop?.(
    feeders.find((f) => f.stopCode === stop.stopCode
      && (isMetrobus(f.network) === isMetrobus(stop.network) || (isMetrobus(stop.network) && f.metrobusLines?.length > 0))) || stop
  ), [feeders, onSelectFeederStop]);

  // getStationFocus only ever reads arrivalStore's cache — it has to, since it
  // also runs inside MapView's floating node every second and must not fire a
  // network request from there. Something has to be the one place that
  // actually asks the API for the Station just clicked, or any Station
  // outside the Strategic Hubs and Major Stations stays "confirmed never
  // fetched" forever, however live its real trains are. That's this effect.
  useEffect(() => {
    if (!station) return undefined;
    let active = true;
    setNoTrains((prev) => (Object.keys(prev).length ? {} : prev)); // another place: its stations have not answered yet
    let round = 0;
    const failed = {}; // failed rounds in a row, per station
    // A failed station is asked again in the next round. After three it gets one round in four, so a long outage costs a request a minute.
    const ask = (properties) => {
      const { name } = properties;
      if (failed[name] >= 3 && round % 4) return null;
      return arrivalStore.getStationArrivals(properties).then((res) => {
        failed[name] = res?.fetchError ? (failed[name] ?? 0) + 1 : 0;
        return res;
      });
    };
    const fetchArrivals = () => {
      round += 1;
      if (station.properties) {
        const id = station.properties.name;
        ask(station.properties)?.then(
          (res) => { if (active) setLiveResult({ id, error: res?.fetchError || null }); },
          () => { if (active) setLiveResult({ id, error: 'arrivals.errors.unavailable' }); },
        );
      }
      nearbyMetro?.forEach((m) => {
        const name = m.feature?.properties?.name;
        if (name) ask(m.feature.properties)?.then((res) => {
          const none = !(res?.length > 0);
          if (active) setNoTrains((prev) => (Boolean(prev[name]) === none ? prev : { ...prev, [name]: none }));
        });
      });
    };
    fetchArrivals();
    // Back from hiding the old answer is stale: show loading, not an end or empty state, until this round answers.
    const stop = visibleInterval(fetchArrivals, ARRIVAL_CHECK_MS, () => {
      round = 3; // the next round asks every station, also a failed one
      if (station.properties) setLiveResult({ id: null, error: null });
      fetchArrivals();
    });
    return () => { active = false; stop(); };
  }, [station, nearbyMetro]);

  useEffect(() => {
    if (!station) return undefined;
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
  }, [station, triggerDismiss]);

  const focus = getStationFocus(station?.properties, now);
  const arrivalsShown = focus.arrivals.length > 0;
  const warmLng = stationCoords?.[0]; const warmLat = stationCoords?.[1];
  // #363: the planner data and the walk tiles around the Station, once the arrivals show and the screen was left alone for WARM_QUIET_MS.
  // Loaded at once, it slowed a second Station's live answer and the map parts of a drag on slow 4G.
  useEffect(() => {
    if (!arrivalsShown || warmLng === undefined) return undefined;
    const touches = ['pointerdown', 'pointermove', 'touchmove', 'wheel'];
    let timer;
    const stop = () => { clearTimeout(timer); touches.forEach((t) => window.removeEventListener(t, wait, true)); };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => { stop(); warmNetwork([warmLng, warmLat]); }, WARM_QUIET_MS); };
    touches.forEach((t) => window.addEventListener(t, wait, { capture: true, passive: true }));
    wait();
    return stop;
  }, [arrivalsShown, warmLng, warmLat]);
  // Nothing loads while live trains show: no lines are handed in.
  const timetableEnded = useServiceEnded({ stationProps: station?.properties, lineIds: focus.arrivals.length ? [] : (focus.servedLines || []), now });
  const boardLines = station ? withRowLines(focus.servedLines || [], focus.arrivals) : [];
  const liveNotices = useLiveNotices(station?.properties, 'metrovalencia', boardLines, now);
  const ownNotices = useStopNotices('metrovalencia', station?.properties?.name, now);
  const notices = withStopNotices(useTodayNotices('metrovalencia', boardLines, now, liveNotices), ownNotices);
  const stationId = station?.properties?.name;
  const view = viewState.id === stationId ? viewState.view : 'now';
  const noticeBlock = useNoticeBlock(`${stationId}|${view}`, bodyRef, { network: 'metrovalencia', notices, boardLines, now });
  if (!station) return null;

  const shownName = station.properties?.label || hubDisplayName(focus.name, t);
  // The arrival store reports why a list is stale as a dictionary key; show it in the viewer's language.
  const fetchErrorText = focus.fetchError && focus.fetchError.startsWith('arrivals.errors.') ? t(focus.fetchError) : focus.fetchError;

  const stationLines = focus.servedLines || [];
  const marks = lineMarks(liveNotices);
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { reportUsage('feature_open', { feature: 'timetable', name: isHubStation(station) ? null : stationId }); wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setViewState({ id: stationId, view: v });
  };
  const pill = <ViewPill view={view} onChange={changeView} t={t} />;
  const viewPill = <SwitchRow pill={pill} block={noticeBlock.button} />; // the Timetable has its own block, for its day
  // Fetch failed, or fetch OK but nothing is due. Until the first fetch settles the station is loading, not failing.
  const settled = liveResult.id === stationId;
  const liveError = focus.fetchError || (settled ? liveResult.error : null);
  const serviceOver = settled && timetableEnded; // a slow live answer is not declared ended early
  const liveFailure = serviceOver ? null : liveError ? 'fetch' : (settled && focus.arrivals.length === 0 ? 'empty' : null);

  const _totalBusLines = feeders.reduce((acc, f) => acc + (f.lines?.length || 0), 0);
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
        className="pressable"
        aria-selected={activeTab === 'split'}
        onClick={() => setActiveTab('split')}
        title={t('stationPanel.tabAllTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 'var(--radius-control)',
          border: '1px solid var(--border-color)',
          background: activeTab === 'split' ? 'var(--accent-ui)' : 'transparent',
          color: activeTab === 'split' ? 'var(--bg-panel-solid)' : 'var(--text-primary)',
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
      </button>

      {/* Tab 2: Metro Trains */}
      <button
        type="button"
        role="tab"
        className="pressable"
        aria-label={t('stationPanel.tabMetroAria')}
        aria-selected={activeTab === 'metro'}
        onClick={() => setActiveTab('metro')}
        title={t('stationPanel.tabMetroTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 'var(--radius-control)',
          border: '1px solid var(--border-color)',
          background: activeTab === 'metro' ? 'var(--accent-ui)' : 'transparent',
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
      </button>

      {/* Tab 3: EMT Bus */}
      <button
        type="button"
        role="tab"
        className="pressable"
        aria-label={t('stationPanel.tabBusAria')}
        aria-selected={activeTab === 'bus'}
        onClick={() => setActiveTab('bus')}
        title={t('stationPanel.tabBusTitle')}
        style={{
          padding: '6px 12px',
          borderRadius: 'var(--radius-control)',
          border: '1px solid var(--border-color)',
          background: activeTab === 'bus' ? 'var(--accent-ui)' : 'transparent',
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
      </button>

      {/* MetroBus (#235): its own network and server, only where a MetroBus stop is in the feeder list */}
      {hasMetrobus && (
        <button
          type="button"
          role="tab"
          className="pressable"
          aria-label={t('stationPanel.tabMetrobusAria')}
          aria-selected={activeTab === 'metrobus'}
          onClick={() => setActiveTab('metrobus')}
          title={t('stationPanel.tabMetrobusTitle')}
          style={{
            padding: '6px 12px', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)',
            background: activeTab === 'metrobus' ? 'var(--accent-ui)' : 'transparent', color: 'var(--text-primary)',
            fontWeight: 600, fontSize: '.84rem', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex',
            alignItems: 'center', gap: 6, boxShadow: 'none', transition: 'background-color 0.15s ease, color 0.15s ease',
          }}
        >
          <MetrobusMark size={16} />
        </button>
      )}

      {/* Tab 4: Renfe Connecting Trains (#230), only where a Renfe station is within walk */}
      {hasRenfe && (
        <button
          type="button"
          role="tab"
          className="pressable"
          aria-label={t('stationPanel.tabTrainAria')}
          aria-selected={activeTab === 'train'}
          onClick={() => setActiveTab('train')}
          title={t('stationPanel.tabTrainTitle')}
          style={{
            padding: '6px 12px', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)',
            background: activeTab === 'train' ? 'var(--accent-ui)' : 'transparent', color: 'var(--text-primary)',
            fontWeight: 600, fontSize: '.84rem', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex',
            alignItems: 'center', gap: 6, boxShadow: 'none', transition: 'background-color 0.15s ease, color 0.15s ease',
          }}
        >
          <RenfeMark size={16} />
        </button>
      )}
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
        borderRadius: 'var(--radius)',
        ...(landscape
          ? sidePanelStyle({ isExpanded, sideways, wide: isMultimodal && activeTab === 'split' && !journey.open /* a Journey has one column */ })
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

      {/* Header: when isPinPlace, tabs + actions in a single compact row; otherwise station name & lines + actions */}
      <header
        className="station-panel-header"
        onClick={keepTap}
        data-drag-surface="true"
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: isPinPlace ? 'nowrap' : 'wrap', gap: '4px 12px', padding: !landscape ? '0 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)',
        }}
      >
        {isPinPlace ? (
          renderMultimodalTabs(true)
        ) : (
          // As wide as the longest word of the name, then it grows: when that does not fit, the buttons go to a second line and no word breaks (as in the Renfe board).
          <div style={{ minWidth: 0, width: 'min-content', display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 auto', overflow: 'hidden' }}>
            <MetroMark
              className="station-header-icon"
              data-testid="station-header-icon"
              {...expandMark}
              size={34}
              fontSize="1.02rem"
            />

            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 6px', minWidth: 0 }}>
                <h2 style={{
                  fontSize: '1.14rem', fontWeight: 600, lineHeight: 1.15,
                  letterSpacing: 0,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  overflowWrap: 'break-word',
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
                    · <WalkMark size={13} /> {metroWalkMin} min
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
                  width: 0, minWidth: '100%', overflowX: 'auto', overflowY: 'hidden', // the badge row scrolls, it does not widen the column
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
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0, marginLeft: 'auto' }}>
          {station.properties?.name !== "Where you're at" && journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
          {landscape && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded((v) => !v);
              }}
              className="station-panel-expand pressable"
              aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
              title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
            >
              {isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          )}

          <button
            onClick={() => journeySheet.guard(triggerDismiss)}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {onOpenFlights && station.properties?.name === 'Aeroport' && !journey.open && (
        <button
          type="button"
          onClick={onOpenFlights}
          className="pressable"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, minHeight: 44, margin: '0 10px 6px', padding: '0 12px',
            borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)', background: 'var(--bg-hover)', color: 'var(--text-primary)',
            fontFamily: 'inherit', fontSize: '.86rem', fontWeight: 700, cursor: 'pointer',
          }}
        >
          <Plane size={16} aria-hidden="true" />
          {t('stationPanel.flights')}
        </button>
      )}

      {/* Body Container */}
      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} tripSheet={{ kind: 'station', key: journey.sheetKey, object: station }} onBack={() => { journey.close(); setIsExpanded(false); }} failure={journey.failure} onRetry={journey.retry} onOpenSettings={journey.openSettings} />
      ) : isMultimodal ? (
        <div style={{ position: 'relative', overflow: 'hidden', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {focus.fetchError && (
            <div role="status" style={{
              margin: '6px 10px', padding: '6px 10px', borderRadius: 12,
              background: 'rgba(255,152,0,.14)', color: 'var(--status-change-text)', fontSize: '.72rem', lineHeight: 1.35,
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
              // A bottom sheet's columns run to the screen edge (#476), so there the space under them is theirs.
              padding: activeTab === 'split' ? `8px ${SPLIT_LAYOUT.sidePadding}px ${landscape ? '8px' : 0}` : 0,
              overflow: 'hidden',
            }}
          >
            <div
              className="independent-metro-scroll"
              style={{
                display: (activeTab === 'bus' || activeTab === 'metrobus') ? 'none' : 'block',
                height: '100%',
                minWidth: 0, // a 1fr column may shrink below its content: the cards wrap, nothing clips the sheet
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                ...(activeTab === 'split'
                  ? { paddingRight: SPLIT_LAYOUT.metroPadRight, borderRight: '1px solid var(--border-color, rgba(255,255,255,0.08))', paddingBottom: columnEnd }
                  : { padding: '8px 12px calc(10px + var(--sheet-end, 0px))' }),
              }}
            >
              <div style={{ display: activeTab === 'train' ? 'none' : 'block' }}>
              <CompactMetroSection
                arrivals={focus.arrivals}
                stationName={focus.name}
                theme={theme}
                now={now}
                stationProps={station.properties}
                lineIds={stationLines}
                walkMetres={metroWalkMeters}
                walkMin={metroWalkMin}
                nearbyMetro={nearbyMetroWithFocus}
                showDistance={activeTab !== 'split'}
                compact={activeTab === 'split'}
                onSelectStation={onSelectStation}
                isPinMode={isMultimodal}
              />
              </div>
              {(activeTab === 'split' || activeTab === 'train') && (
                <RenfeConnectingTrains coords={station.geometry?.coordinates} compact={activeTab === 'split'} onSelectRenfeStation={onSelectRenfeStation} />
              )}
            </div>

            <div
              className="independent-bus-scroll"
              style={{
                display: (activeTab === 'metro' || activeTab === 'train') ? 'none' : 'block',
                height: '100%',
                minWidth: 0, // a 1fr column may shrink below its content: the cards wrap, nothing clips the sheet
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                ...(activeTab === 'split' ? { paddingLeft: SPLIT_LAYOUT.busPadLeft, paddingBottom: columnEnd } : { padding: '8px 12px calc(10px + var(--sheet-end, 0px))' }),
              }}
            >
              <ConnectingBusSection
                key={tabNetwork || 'all'}
                network={tabNetwork === 'all' ? undefined : tabNetwork}
                stationName={focus.name}
                stationCoords={station.geometry?.coordinates}
                feeders={feedersByNetwork[tabNetwork || 'all']}
                theme={theme}
                showDistance={activeTab !== 'split'}
                compact={activeTab === 'split'}
                active={Boolean(tabNetwork)}
                onSelectFeederStop={selectOriginalFeeder}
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
            padding: '0 10px calc(8px + var(--sheet-end, 0px))',
          }}
        >
          {view === 'timetable' ? (
            <StationTimetable
              key={station.properties?.name}
              stationProps={station.properties}
              lineIds={stationLines}
              now={now}
              pill={pill}
              left={Boolean(noticeBlock.button)}
            />
          ) : (
            <>
              {/* flow-root: the row's margins stay inside, or a stuck row loses the room its "+n", ring and touch area need. */}
              <div ref={pillRef} style={{ display: 'flow-root', position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
                {viewPill}
              </div>
              {noticeBlock.cards}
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
                  settled ? (
                    <p style={{ padding: 16, textAlign: 'center', fontSize: '.8rem', color: 'var(--text-secondary)' }}>
                      {t(serviceOver ? 'stationPanel.serviceEnded' : 'stationPanel.noLiveTrains')}
                    </p>
                  ) : (
                    <p data-testid="arrivals-loading" style={{ padding: '24px 16px', textAlign: 'center', margin: 0 }}>
                      <WaveDots size={6} />
                    </p>
                  )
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
                              ...marked(marks[a.line]),
                            }}
                          >
                            {a.line}
                            <LineMark kind={marks[a.line]} />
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
                              <RowLive row={a} now={now} />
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
                              <RowLive row={a} now={now} gap={5} />
                              <span className="station-arrival-num">{countdownLabel(a.seconds, t('common.due'), clockAt(a.targetTimestamp ?? now + a.seconds * 1000))}</span>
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
                    <TimetableFill asRows stationProps={station.properties} lineIds={stationLines} arrivals={focus.arrivals} now={now} markOf={(r) => marks[r.line]} />
                  </tbody>
                </table>
              )}
              {focus.arrivals.length === 0 && (
                <TimetableFill stationProps={station.properties} lineIds={stationLines} arrivals={focus.arrivals} now={now} markOf={(r) => marks[r.line]} />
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

export default StationPanel;
