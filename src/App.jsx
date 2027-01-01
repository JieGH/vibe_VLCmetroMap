import React, { useState, useEffect, useLayoutEffect, useRef, lazy, Suspense, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { lazyPart } from './components/lazyPart';
import LoadFailed, { FloatingLoadFailed } from './components/LoadFailed';
import { webgl2Supported } from './utils/webgl2';
// Early preload: initiates MapView bundle fetch immediately on module evaluation
const mapViewPromise = import('./components/MapView');
mapViewPromise.catch(() => {}); // the failure is handled when the map renders; this only keeps it from being reported as unhandled
// The first load uses the early preload; a retry imports again.
let loadMapView = () => { loadMapView = () => import('./components/MapView'); return mapViewPromise; };
// Without WebGL2 the map cannot start: the same Failed place says so, without a retry, and search and boards keep working (#417).
const NoMap = () => <LoadFailed textKey="loadFailed.noWebgl" style={{ position: 'absolute', inset: 0, justifyContent: 'center', background: 'var(--bg-canvas)' }} />;
const MapView = lazyPart(
  () => (webgl2Supported() ? loadMapView() : Promise.resolve({ default: NoMap })),
  (p) => <LoadFailed {...p} textKey="loadFailed.map" style={{ position: 'absolute', inset: 0, justifyContent: 'center', background: 'var(--bg-canvas)' }} />,
  <div className="map-loading-placeholder" style={{ position: 'absolute', inset: 0, background: 'var(--bg-canvas)' }} />,
);
import Sidebar from './components/Sidebar';
import SearchBar from './components/SearchBar';
import StationPanel from './components/StationPanel';
import DashboardBoard from './components/DashboardBoard';
import AboutModal from './components/AboutModal';
import LocateButton from './components/LocateButton';
import ZoomButtons from './components/ZoomButtons';
import NorthButton from './components/NorthButton';
import HubChips from './components/HubChips';
import WelcomeScreen from './components/WelcomeScreen';
import FeedbackModal from './components/FeedbackModal';
import WhatsNewModal from './components/LazyWhatsNewModal';
import MovedNotice from './components/MovedNotice';
import BetaInvite from './components/BetaInvite';
import { locate, findNearestStation, NEAREST_STATION_RANGE_M } from './services/userLocation';
import { createLiveTracker, createLiveFixChannel, IDLE_STOP_AFTER_MS } from './services/liveTracking';
import { useHeadingUp } from './components/useHeadingUp';
import { createAutoLocator } from './services/autoLocate';
import { isInNetworkRegion } from './utils/mapRegion';
import { pendingTrip } from './utils/tripStore';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import LocationRationale from './components/LocationRationale';
import { isAndroid, isAndroidWebWithBack, updatesFromGitHub } from './utils/platform';
import UpdateCard from './components/UpdateCard';
import { useAppUpdate } from './services/useAppUpdate';
import { resolveBackAction, JOURNEY_BACK, END_TRIP_BACK, ABOUT_BACK } from './utils/androidBack';
import { initialTheme, watchSystemTheme } from './utils/systemTheme';
import { getStoredThemeMode, setStoredThemeMode } from './utils/themeMode';
import { openAppSettings, setBarsTheme } from './services/openSettings';
import arrivalStore from './services/arrivalStore';
import { getWindowScreenPreset, getPresetFontSize } from './utils/screenPreset';
import { getStoredFontSize, setStoredFontSize, applyFontSize, watchTextZoom } from './utils/fontSize';
import { useTranslation } from './i18n';
import { Search, X } from 'lucide-react';
import AppBadge from './components/AppBadge';
import setupInputScrollDragPrevention from './utils/preventInputScrollDrag';
import { isChunkLoadError, reloadOnceForNewBuild, setupChunkErrorRecovery } from './utils/chunkReload';
import { startRegionCheck } from './services/regionCheck';
import { useNetworkNotice } from './services/useNetworkNotice';
import { setupIncidentReporting, reportNormalUserVisit, reportStationAccess, reportApiTrouble, reportUsage, usageStopName, usageLineName } from './utils/telemetry';
import { watchApiTrouble } from './services/apiTroubleWatch';
import { isCentrePinActive, shouldLeaveCentreMode, buildCentrePing } from './utils/centrePin';
import { centreGesture } from './utils/centrePinBuffer';
import { isHubStation, isGpsHub, captureReturnContext, resolveReturn, reconcileReturnContext, buildGpsHub, shouldRefreshGpsHub, stationPanelKey, mayApplyLocateHub, autoLocateMayAct } from './utils/returnContext';
import BusLineInspector from './components/BusLineInspector';
import { getMetrobusLineView } from './data/metrobusLineView';
import BusStopBoard from './components/BusStopBoard';
import ServiceStatusBar from './components/ServiceStatusBar';
import QuickAccess from './components/QuickAccess';
import { serviceStatusOn } from './utils/serviceStatusSwitch';
import { closeBoardStatus, dropBoardStatus, useBoardStatusOpen } from './services/boardStatus';
import { flightBoardOn } from './utils/flightBoardSwitch';
import { FLIGHT_BACK } from './utils/flightBoard';
import { MOBILE_BREAKPOINT_PX, fitsDashboard, menuCoversPanel, currentWindow } from './utils/layout';
import { useFlightBoardOff } from './services/flightBoardOff';
import BoardSheet from './components/BoardSheet';
import GetMeHereButton from './components/journey/GetMeHereButton';
import gtfsData from './data/gtfs_expanded.json';
import { AirportMark } from './components/ModeMarks';
import { trapFocus } from './utils/trapFocus';
// The first paint never loads these; a failure shows a small card above the map.
const RenfeStationBoard = lazyPart(() => import('./components/RenfeStationBoard'), FloatingLoadFailed);
const RenfeTrainPanel = lazyPart(() => import('./components/RenfeTrainPanel'), FloatingLoadFailed);
// Its own chunk, loaded when opened (#303). Like the map's: a missing file after a deploy reloads once. Offline, or after that, the board says it could not load
// and can be closed; the next opening tries again, because lazy() would keep the failure for ever.
let flightBoardFailed = false;
const loadFlightBoard = () => import('./components/FlightBoard').catch((err) => {
  if (isChunkLoadError(err) && reloadOnceForNewBuild()) return new Promise(() => {});
  flightBoardFailed = true;
  return { default: () => <FlightNotice textKey="flights.loadFailed" /> };
});
const FlightNotice = ({ textKey }) => { const { t } = useTranslation(); return <p role="status" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}>{t(textKey)}</p>; };
let FlightBoard = lazy(loadFlightBoard);
// Every way of opening the board (button, Forward, a popstate to ?mode=flights) makes a fresh attempt after a failure.
const retryFlightBoard = () => { if (flightBoardFailed) { flightBoardFailed = false; FlightBoard = lazy(loadFlightBoard); } };
import { guardTrip } from './utils/tripGuard';
import { watchSidePanelEdge } from './utils/sidePanelEdge';
import EndTripDialog from './components/journey/EndTripDialog';
import { useJourneyTracking } from './components/journey/useJourneyTracking';
import { getRealBusLines } from './data/emtData';
import './index.css';

// How long a locate's answer stays on screen. Long enough to read a refusal,
// short enough that it is gone before it becomes furniture.
const LOCATE_NOTICE_MS = 6000;
const AEROPORT = gtfsData.features.find((f) => f.properties?.stop_id === '182' && f.geometry.type === 'Point');

// How long the floating walking box stays before it hides itself.

// Dashboard mode is bookmarkable so an unattended tablet can boot straight into
// it, and reachable from a button so it is discoverable from the map.
// Only in a wide window: the board's names are cut on a phone (#413), so the menu does not offer it there and nor does the address.
const readMode = () =>
  fitsDashboard(...currentWindow()) && new URLSearchParams(window.location.search).get('mode') === 'dashboard' ? 'dashboard' : 'map';

// The Flight Board opens over the map, so it is not a `mode`: the map, the journey and the open sheet stay where they are (#303).
const readFlights = () => flightBoardOn() && new URLSearchParams(window.location.search).get('mode') === 'flights';

// The sheet of a trip that was running when the app or page closed (#437): chosen in the first render, so the map never shows
// other cards first. The sheet then opens its own trip (useGetMeHere, JourneyUI).
const restoredSheet = (kind) => { const sheet = pendingTrip()?.sheet; return sheet?.kind === kind ? sheet.object : null; };

function App() {
  const { t } = useTranslation();
  const android = isAndroid();
  // The animated splash covers initial loading on web and iOS while MapView and train arrivals
  // initialize in the background, smoothly fading out once the map is ready. Skipped on Android
  // because the OS system window splash already covers it.
  const [showWelcome, setShowWelcome] = useState(() => !android);
  const [mapReady, setMapReady] = useState(false);
  const [map, setMap] = useState(null); // for the zoom buttons
  // Same default on every platform: Auto, following the OS dark/light setting until the viewer picks Light or Dark.
  const [themeMode, setThemeMode] = useState(getStoredThemeMode);
  const [theme, setTheme] = useState(() => (themeMode === 'system' ? initialTheme(true) : themeMode));
  const [rationale, setRationale] = useState(null);
  const [mode, setMode] = useState(readMode);
  const [flightsOpen, setFlightsOpen] = useState(readFlights);
  const flightsOff = useFlightBoardOff();
  const [activeBusLine, setActiveBusLine] = useState(null);
  const [statusNetwork, setStatusNetwork] = useState(null); // the network whose service status sheet is open, asked from the top bar
  const boardStatusOpen = useBoardStatusOpen(); // or one opened above a board (ADR-0037)
  // A bus stop and a line card can be open together; Back closes the one opened last (#486).
  const [lineOnTop, setLineOnTop] = useState(false);
  const activeBusLineRef = useRef(null);
  activeBusLineRef.current = activeBusLine;
  const [selectedBusStop, setSelectedBusStop] = useState(() => restoredSheet('busStop'));
  const [selectedRenfeStation, setSelectedRenfeStation] = useState(() => restoredSheet('renfe')); // #215 ring on the map, #216 its board
  const [selectedRenfeTrain, setSelectedRenfeTrain] = useState(null); // #218 tripId of a tapped live train; its panel reads the live data from renfeTrains
  const [renfeTrains, setRenfeTrains] = useState([]);
  const selectedBusStopRef = useRef(null);
  selectedBusStopRef.current = selectedBusStop;
  const selectedRenfeStationRef = useRef(null);
  selectedRenfeStationRef.current = selectedRenfeStation;
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // The side panel of a sideways phone takes what is left beside the bar (sidePanelStyle). Measured with the menu closed only: an open menu moves and narrows the bar.
  const topBarRef = useRef(null);
  useLayoutEffect(() => {
    const bar = topBarRef.current;
    if (!bar || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      if (bar.classList.contains('sidebar-collapsed')) bar.parentElement.style.setProperty('--top-bar-width', `${bar.getBoundingClientRect().width}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [mode]);
  const searchBtnRef = useRef(null);
  // On a wide window the search button gets the focus back when the field closes, unless something that opened took it ("End your trip?").
  useEffect(() => {
    if (!isSearchOpen) return undefined;
    return () => queueMicrotask(() => {
      if (window.innerWidth > MOBILE_BREAKPOINT_PX && document.activeElement === document.body) searchBtnRef.current?.focus({ preventScroll: true });
    });
  }, [isSearchOpen]);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [aboutSection, setAboutSection] = useState(null); // 'privacy' opens About on its Privacy screen
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  const [isAppDownloadOpen, setIsAppDownloadOpen] = useState(false);

  const handleCloseWhatsNew = () => setIsWhatsNewOpen(false);

  // One dialog at a time: both lie on the same layer.
  const openWhatsNewFromAbout = () => {
    setIsAboutOpen(false);
    setIsWhatsNewOpen(true);
  };

  const handleContactAuthorFromWhatsNew = () => {
    handleCloseWhatsNew();
    setIsFeedbackOpen(true);
  };
  const [selectedStation, setSelectedStation] = useState(() => restoredSheet('station'));
  const selectedStationRef = useRef(selectedStation);
  useEffect(() => {
    selectedStationRef.current = selectedStation;
  }, [selectedStation]);

  const [activeLineFilter, setActiveLineFilter] = useState([]);
  // Always null: nothing currently triggers a line hover, but MapView still
  // accepts this prop to dim other lines when one does.
  const hoverLine = null;
  // A dropped pin or searched address is shown with its map-click location, as before the restart (the GPS dot comes back with the tracker).
  const [userLocation, setUserLocation] = useState(() => {
    const sheet = restoredSheet('station');
    return sheet && isHubStation(sheet) ? buildCentrePing(sheet.geometry.coordinates, Date.now()).userLocation : null;
  });
  const [locateState, setLocateState] = useState('idle');
  const [locateNotice, setLocateNotice] = useState(null);
  // The Station the floating walking box points at; null hides the box. The
  // distance is not stored: the box recomputes it from the latest fix.
  const userLocationRef = useRef(null);
  useEffect(() => {
    userLocationRef.current = userLocation;
  }, [userLocation]);
  // Live tracking (#104, ADR-0012). Per-fix positions travel on a channel straight to the map marker, so a fix
  // every few seconds never re-renders the app; only the larger-movement anchor below updates React state.
  const liveFixChannelRef = useRef(null);
  if (!liveFixChannelRef.current) liveFixChannelRef.current = createLiveFixChannel();
  const liveTrackerRef = useRef(null);
  // True while the camera follows the dot; broken by a manual pan or by choosing a stop, restored by locate.
  const [following, setFollowing] = useState(false);
  // Centre-pin mode (#135): entered by a locate press or a map tap; while on, a manual pan moves the pin to the map centre.
  // `{ fix }` (the GPS fix the dot stays at; null for a map tap without GPS) while on, null otherwise.
  const [centre, setCentre] = useState(null);
  const [journeyOverlay, setJourneyOverlay] = useState(null); // what the map draws for a Journey detail or trip
  const [journeyRecenter, setJourneyRecenter] = useState(0); // bumped by the locate button while On trip
  // A journey screen (list, detail or trip) is showing. A restored trip is open from the first render, so a fix that comes back before the sheet reports it is not taken for a closed journey.
  const [journeyOpen, setJourneyOpen] = useState(() => Boolean(pendingTrip()));
  // The train panel makes way for any other pick, as the Renfe board does.
  useEffect(() => { if (journeyOpen || selectedStation || selectedBusStop || selectedRenfeStation || activeBusLine) setSelectedRenfeTrain(null); }, [journeyOpen, selectedStation, selectedBusStop, selectedRenfeStation, activeBusLine]);
  const onTrip = Boolean(journeyOverlay?.onTrip);
  // Read by locate callbacks that outlive the render that made them.
  const onTripRef = useRef(false);
  onTripRef.current = onTrip;
  const journeyOpenRef = useRef(false);
  journeyOpenRef.current = journeyOpen;
  const centreMode = Boolean(centre);
  const centreModeRef = useRef(false);
  centreModeRef.current = centreMode;
  // True while the search field has focus; the chip row steps aside then.
  const [searchFocused, setSearchFocused] = useState(false);
  // Where the sheet sits, so the bottom-right stack can ride above (portrait)
  // or beside (landscape) it instead of overlapping.
  const [sheetSide, setSheetSide] = useState('none'); // 'portrait' (bottom sheet), 'landscape' (side panel) or 'none'
  const bottomStackRef = useRef(null);
  const mapCreditRef = useRef(null); // lifted over the sheet by the same --sheet-lift as the bottom stack
  const autoLocatorRef = useRef(null);
  // The hub object a locate (auto or press) opened itself, so its own refinement may update it while
  // anything the viewer picked, or a hub they closed, may not (#189 N5).
  const ownHubRef = useRef(null);
  const ownGenRef = useRef(0);
  // Counts every pick of a stop, station or line; a locate that sees it move since it began stands down.
  const pickSeqRef = useRef(0);
  // A journey that ended, or Heading-up: the static dot takes the last live fix, so it does not jump back.
  const keepDot = (last) => {
    if (last) setCentre((c) => (c?.fix ? { ...c, fix: { ...c.fix, coordinates: last.coordinates, accuracy: last.accuracy, updatedAt: last.updatedAt } } : c));
  };
  // Where the dot is when no live fix has arrived.
  const dotFix = () => (centreModeRef.current && centre?.fix) || userLocationRef.current;
  const handleLocateRef = useRef(null);
  // Heading-up (#546, ADR-0036). Tracking runs while it is on: the pin a locate drops stops it otherwise (ADR-0013).
  const heading = useHeadingUp({
    map,
    liveFixChannel: liveFixChannelRef.current,
    getDot: () => dotFix()?.coordinates,
    onStart: () => {
      const dot = liveFixChannelRef.current.get() ?? dotFix();
      if (liveTrackerRef.current.state !== 'tracking') liveTrackerRef.current.start({ coordinates: dot.coordinates, accuracy: dot.accuracy });
    },
    onEnd: keepDot,
    onFail: (why) => {
      if (why === 'refused') setLocateNotice({ text: t('locate.compassRefused'), _ts: Date.now() });
      else handleLocateRef.current({ retry: true }); // no compass: the press does what it did before
    },
  });
  // Journeys are north up (ADR-0036). In the report itself, so that a fit that follows replaces this turn.
  const handleJourneyOpen = useCallback((open) => {
    if (open) { heading.end(); heading.northUp(); }
    setJourneyOpen(open);
  }, [heading.end, heading.northUp]);
  const clearPin = () => {
    setUserLocation(null);
    userLocationRef.current = null;
  };
  // The status sheet has two askers, the top bar and a board (ADR-0037).
  const closeStatusSheets = () => { setStatusNetwork(null); dropBoardStatus(); };
  const registerPick = () => {
    if (backStateRef.current.flightBoardOpen) closeFlights(); // the map and the top bar stay usable under the board, so a pick makes way for it
    closeStatusSheets(); // and under the status sheet
    autoLocatorRef.current?.interrupt();
    heading.end(); // before the camera goes to the pick, so that the next heading cannot pull it back
    setFollowing(false);
    pickSeqRef.current += 1;
    lineTokenRef.current += 1; // a MetroBus line still loading must not replace what was picked since
  };

  // The train API refusing this network (VPN, blocked IP) after repeated
  // evidence, #123. Dismissing hides it until a good answer clears the state and
  // a new refusal follows.
  const [trainRefused, setTrainRefused] = useState(() => arrivalStore.isApiRefused());
  const [refusalDismissed, setRefusalDismissed] = useState(false);
  const networkNotice = useNetworkNotice();
  const networkNoticeText = networkNotice ? t(`app.${networkNotice}Notice`) : '';
  const [regionDismissed, setRegionDismissed] = useState(false);
  // A notice that comes back (VPN switched on again) or changes kind is news again, even if an earlier one was dismissed.
  useEffect(() => { setRegionDismissed(false); }, [networkNotice]);
  useEffect(() => { startRegionCheck(); }, []);
  useEffect(() => arrivalStore.subscribe(() => {
    const refused = arrivalStore.isApiRefused();
    setTrainRefused(refused);
    if (!refused) setRefusalDismissed(false);
  }), []);

  // Set up incident reporting and report normal human user access to Telegram
  useEffect(() => {
    setupIncidentReporting();
    setupChunkErrorRecovery();
    // Telegram alert when EMT or FGV starts refusing this client (#144).
    const stopApiWatch = watchApiTrouble({ report: reportApiTrouble });
    const visit = () => {
      const station = selectedStationRef.current?.properties?.name || selectedStationRef.current?.name;
      reportNormalUserVisit({ station });
    };
    const timer = setTimeout(visit, 2000);
    // Coming back after 30 minutes is a new Session (ADR-0029); inside one Session this sends nothing.
    const onVisible = () => { if (document.visibilityState === 'visible') visit(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); stopApiWatch(); };
  }, []);

  const handleSelectBusLine = (busLine) => {
    if (busLine) reportUsage('feature_open', { feature: 'bus_line', name: usageLineName(busLine) });
    registerPick();
    setActiveBusLine(busLine);
    setLineOnTop(true);
    setSelectedStation(null);
    setSelectedRenfeStation(null);
  };

  const handleSelectRenfeTrain = (train) => {
    if (train) {
      reportUsage('feature_open', { feature: 'renfe_train', name: train.line ?? null });
      registerPick();
      setReturnCtx(null);
      setSelectedStation(null);
      setSelectedBusStop(null);
      setSelectedRenfeStation(null);
      setActiveBusLine(null);
      if (userLocationRef.current?.isMapClick) clearPin();
      setRenfeTrains([train]); // seeds the panel; later polls replace it
    }
    setSelectedRenfeTrain(train?.tripId ?? null);
  };
  // A Renfe Station (#215) shows a ring and its board (#216); picking it makes the other sheets and the pin make way, like a bus stop does.
  const handleSelectRenfeStation = (renfe, ctx = null) => {
    if (renfe) {
      reportUsage('feature_open', { feature: 'renfe_station', name: renfe.name ?? null });
      registerPick();
      setReturnCtx(ctx);
      setSelectedStation(null);
      setSelectedBusStop(null);
      setActiveBusLine(null);
      if (!ctx && userLocationRef.current?.isMapClick) clearPin();
    }
    setSelectedRenfeStation(renfe && { ...renfe, coordinates: renfe.coordinates ?? [renfe.lon, renfe.lat] }); // a search result is a raw row, with lon and lat
  };

  // Only the latest MetroBus line request may open; any other pick bumps the token, and a trip started meanwhile stays.
  const lineTokenRef = useRef(0);
  const openMetrobusLine = (lineRef) => {
    const token = ++lineTokenRef.current;
    getMetrobusLineView(lineRef)
      .then((view) => { if (view && token === lineTokenRef.current && !onTripRef.current) handleSelectBusLine(view); })
      .catch((err) => console.warn('MetroBus line failed to load', err));
  };

  // A MetroBus line from search opens through its line view (#199); null clears like an EMT line.
  const handleSearchBusLine = (busLine) => {
    if (busLine?.network === 'metrobus') openMetrobusLine(busLine.id);
    else handleSelectBusLine(busLine);
  };

  // The split-view hub a stop/station was opened from; closing that view
  // returns to it (#105). A line card opened over the stop keeps it (#486); any other way of selecting something clears it.
  const returnCtxRef = useRef(null);
  // State twin of the ref, so effects (centre-mode exit) derive from state rather than reading the ref.
  const [hasReturnContext, setHasReturnContext] = useState(false);
  const setReturnCtx = (ctx) => {
    returnCtxRef.current = ctx;
    setHasReturnContext(Boolean(ctx));
  };

  // Drop the context once what it was opened from is no longer what is showing.
  useEffect(() => {
    setReturnCtx(reconcileReturnContext(returnCtxRef.current, { selectedStation, selectedBusStop, selectedRenfeStation }));
  }, [selectedStation, selectedBusStop, selectedRenfeStation]);

  const openBusStop = (busStop, ctx) => {
    if (busStop) { reportUsage('feature_open', { feature: 'bus_stop', name: usageStopName(busStop) }); registerPick(); }
    setReturnCtx(ctx || null);
    setSelectedBusStop(busStop);
    if (busStop) {
      setLineOnTop(false);
      setSelectedStation(null);
      setSelectedRenfeStation(null);
      if (!ctx && userLocationRef.current?.isMapClick) {
        clearPin();
      }
    }
  };

  // Map markers and the bus line inspector: closing goes back to the map.
  const handleSelectBusStop = (busStop) => openBusStop(busStop, null);
  // A Connecting Trains card: Back returns to the station sheet, as from a Metro row (#231).
  const handleSelectRenfeStationFromHub = (renfe) =>
    handleSelectRenfeStation(renfe, renfe ? captureReturnContext({ selectedStation, userLocation }) : null);
  const closeRenfeStation = () => {
    setSelectedRenfeStation(null);
    restoreReturnContext();
  };

  // Tapped inside the split view: remember the hub.
  const handleSelectBusStopFromHub = (busStop) =>
    openBusStop(busStop, busStop ? captureReturnContext({ selectedStation, userLocation }) : null);

  // Leave the stop/station view: back to the remembered hub, else the map.
  const restoreReturnContext = () => {
    const back = resolveReturn(returnCtxRef.current, userLocationRef.current);
    setReturnCtx(null);
    if (!back) return false;
    setSelectedStation(back.selectedStation);
    setUserLocation(back.userLocation);
    userLocationRef.current = back.userLocation;
    return true;
  };

  const [fontSize, setFontSize] = useState(() =>
    getStoredFontSize(
      getPresetFontSize(getWindowScreenPreset(), { isNative: Capacitor.isNativePlatform() }),
    ),
  );
  useEffect(() => {
    applyFontSize(fontSize);
    return watchTextZoom(fontSize);
  }, [fontSize]);

  const handleSelectFontSize = (newSize) => {
    setFontSize(newSize);
    setStoredFontSize(newSize);
  };

  // Auto follows the OS dark/light setting on every platform and is the default.
  // Picking Light or Dark (sidebar or top-bar toggle) stops following.
  const applyTheme = (next) => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#1D1D29' : '#f0f2f5');
  };
  useEffect(() => {
    if (themeMode !== 'system') return undefined;
    const sync = () => applyTheme(initialTheme(true));
    sync();
    // The change event can be missed while the app is in the background; re-read on return.
    const onVisible = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', sync);
    const unwatch = watchSystemTheme(applyTheme);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', sync);
      unwatch();
    };
  }, [themeMode]);

  // Status bar icons follow the app's theme, not the phone's (Android and iPhone).
  useEffect(() => {
    if (Capacitor.isNativePlatform()) setBarsTheme(theme === 'dark', themeMode === 'system');
  }, [theme, themeMode]);

  const handleSelectTheme = (mode) => {
    setThemeMode(mode);
    setStoredThemeMode(mode);
    if (mode !== 'system') applyTheme(mode);
  };

  // Station click — opens the multimodal hub card with walking metrics
  const handleSelectStation = (station, options = {}, ctx = null) => {
    // The centre pin republishing itself is not a pick.
    // The press-time pin (options.placed) is the app placing the hub it already shows: not a pick, and it keeps
    // the locate's claim, so the exact fix that follows still refines it. Over anything else it counts as a drag.
    // options.walked: the pin following the dot in Heading-up (#546), not a pick either.
    const placedOnOwnHub = (options.placed || options.walked) && ownHubRef.current && selectedStationRef.current === ownHubRef.current;
    if (!options.centrePin) registerPick();
    else if (placedOnOwnHub) ownHubRef.current = station;
    else if (!options.walked) pickSeqRef.current += 1; // A drag is the viewer's hand: a locate in flight must not replace the pin
    setReturnCtx(ctx);
    setSelectedStation(station);
    if (!station) {
      if (userLocationRef.current?.isMapClick || userLocationRef.current?.status === 'located') {
        clearPin();
      }
    } else {
      setSelectedBusStop(null);
      setSelectedRenfeStation(null);
      if (!isHubStation(station)) setActiveBusLine(null); // a pin or the GPS hub is no station: its sheet and the line card stay open together
    }
    // A map tap (Map Ping) enters centre mode without needing a GPS fix (no blue dot to keep); the centre pin's
    // own republish (options.centrePin) leaves it as it is.
    if (options.userLocation?.isMapClick && !options.centrePin) setCentre((prev) => prev || { fix: null });
    if (options.userLocation) {
      setUserLocation(options.userLocation);
      userLocationRef.current = options.userLocation;
    } else if (station && !station.isPin && !station.properties?.isPin && station.properties?.name !== 'Map Ping' && station.properties?.name !== "Where you're at") {
      // User explicitly picked a Metro station: clear any previous pin / GPS ping
      if (userLocationRef.current?.isMapClick || userLocationRef.current?.status === 'located') {
        clearPin();
      }
    }

    const stName = station?.properties?.name || station?.name;
    // Pins are reported by reportMapPin, with their coordinates.
    if (stName && !station.isPin && !station.properties?.isPin) {
      reportStationAccess(stName, {
        lines: station?.properties?.lines,
        zone: station?.properties?.zona || station?.properties?.zone,
      });
    }
  };

  // Tapped inside the split view: a real metro station remembers the hub.
  const handleSelectStationFromHub = (station, options = {}) =>
    handleSelectStation(
      station,
      options,
      station && !isHubStation(station) ? captureReturnContext({ selectedStation, userLocation }) : null
    );

  // Toggle sidebar menu. Opening the menu exits active station focus
  // so the menu has clear visibility without panel collision. On a trip, opening asks first.
  const openSidebar = () => {
    if (selectedStationRef.current) {
      setSelectedStation(null);
      // The pin belongs to the sheet it opened: hiding the sheet removes it too.
      if (userLocationRef.current?.isMapClick) {
        clearPin();
      }
    }
    setIsSidebarOpen(true);
  };
  const handleToggleSidebar = () => {
    if (window.innerWidth <= MOBILE_BREAKPOINT_PX) closeStatusSheets(); // there the menu covers the bar and the panel
    if (isSidebarOpen) setIsSidebarOpen(false);
    else guarded('ui', openSidebar)();
  };

  // Turns a locate() result into the sentence shown in the notice — built
  // from status/reason/station rather than read off result.message, so the
  // notice follows the UI language even though userLocation.js's own message
  // stays English-only (it is a library function, not UI).
  const describeLocateResult = (result) => {
    if (result.status !== 'located') {
      return t(`locate.${result.status}`);
    }
    if (result.reason === 'imprecise') return t('locate.imprecise');
    if (result.reason === 'out-of-range') return t('locate.outOfRange');
    if (result.nearestStation) {
      return t('locate.nearestStation', {
        station: result.nearestStation.properties.name,
        distance: Math.round(result.distance),
      });
    }
    return result.message;
  };

  // Android only: explain what location is for before the system prompt, so
  // the viewer is never asked cold. Resolves true on Continue, false on Not now.
  // Held in a ref because the launch-time locator is created once.
  const requestRationaleRef = useRef(null);
  requestRationaleRef.current = android
    ? () => new Promise((resolve) => setRationale((prev) => {
      prev?.resolve(false);
      return { resolve };
    }))
    : null;
  const answerRationale = (allowed) => {
    setRationale((current) => {
      current?.resolve(allowed);
      return null;
    });
  };
  const beforePrompt = () => requestRationaleRef.current?.() ?? Promise.resolve(true);
  const locateFix = useCallback(() => locate({ beforePrompt: android ? () => requestRationaleRef.current?.() ?? Promise.resolve(true) : undefined }), [android]);

  // A locate press enters centre-pin mode (#135), keeping the fix so the blue dot stays where it was.
  const enterCentreMode = (fix) => setCentre({ fix });

  // A locate press (#334): when the viewer touched the map after the first fix, a later delivery moves only the dot (and a
  // GPS hub still showing); camera, pin and following stay as they are. A Map Ping keeps userLocation, so the
  // dot then follows centre.fix.
  const moveDotOnly = (fix, mayTouchLocation) => {
    setCentre((c) => (c ? { ...c, fix } : c));
    if (mayTouchLocation && !userLocationRef.current?.isMapClick) {
      applyUserLocation(fix, false, false);
      refreshGpsHub(fix, false); // the sheet lists around userLocation, so a GPS hub still showing (no pin published yet) moves with it
    }
  };

  // Refresh the GPS hub (geometry, nearest station) in place; fetchedAt is untouched so the camera is not
  // re-framed. Only when the hub itself is showing; a stop opened from it is refreshed on return.
  const refreshGpsHub = (fix, centreMode = centreModeRef.current) => {
    if (!shouldRefreshGpsHub({ selectedStation: selectedStationRef.current, selectedBusStop: selectedBusStopRef.current, centreMode })) return;
    const hub = buildGpsHub(fix);
    // Keep the locate's claim on the hub it opened across the rebuild.
    if (selectedStationRef.current === ownHubRef.current) ownHubRef.current = hub;
    selectedStationRef.current = hub;
    setSelectedStation(hub);
  };

  // Applies a User Location fix to the state. Does not displace a Station
  // the viewer has chosen manually while a background refinement was in flight.
  const applyUserLocation = (fix, updateStation = true, follow = true) => {
    setUserLocation(fix);
    userLocationRef.current = fix;
    if (fix.status === 'located' && fix.coordinates) {
      // A fresh fix resets the live dot and (re)starts following and tracking from it.
      liveFixChannelRef.current.publish(null);
      liveTrackerRef.current.start({ coordinates: fix.coordinates, accuracy: fix.accuracy });
      if (follow) setFollowing(true); // an exact fix on a touched map must not pull it back (ADR-0012)
    }
    if (fix.nearestStation) {
      // The multimodal hub answers a successful fix; the notice is for errors only.
    } else {
      setLocateNotice({ text: describeLocateResult(fix), _ts: Date.now() });
    }
    if (updateStation) {
      const targetStation = fix.coordinates
        ? buildGpsHub(fix)
        : fix.nearestStation;

      if (targetStation) {
        // The hub is the one sheet: a bus stop, its return context and the line inspector make way.
        setSelectedBusStop(null);
        setSelectedRenfeStation(null);
        setReturnCtx(null);
        setActiveBusLine(null);
        setSelectedStation(targetStation);
        selectedStationRef.current = targetStation;
        ownHubRef.current = targetStation;
      }
      const stName = fix.nearestStation?.properties?.name || fix.nearestStation?.name;
      if (stName) {
        reportStationAccess(stName, {
          lines: fix.nearestStation?.properties?.lines,
          zone: fix.nearestStation?.properties?.zona || fix.nearestStation?.properties?.zone,
        });
      }
    }
  };

  // The locate button. One press takes a fix, frames it against the Nearest
  // Station and opens that Station's departures — deliberately compounding the
  // three, against the rule three lines above that a Station click never moves
  // the map. That rule is about incidental clicks; this is a single explicit
  // ask, and answering "where am I" without moving the map would answer
  // nothing. It is the only exception.
  // "Centred" (ADR-0036): the camera is still on the dot. A dot as old as a rested one is located again first.
  const isCentred = () => {
    if (!following || journeyOpen || onTrip || !userLocation) return false;
    if (liveTrackerRef.current.state === 'tracking') return true;
    const dot = liveFixChannelRef.current.get() ?? dotFix();
    return Date.now() - (dot?.updatedAt ?? dot?.fetchedAt) < IDLE_STOP_AFTER_MS;
  };

  const handleLocate = async ({ retry = false } = {}) => {
    if (!retry) reportUsage('feature_open', { feature: 'locate' }); // a press of the button; the launch-time locate does not come through here
    // On trip the button recenters on the current step and resumes following; it takes no fix.
    if (journeyOverlay?.view === 'trip') { setJourneyRecenter((n) => n + 1); return; }
    // A press while a fix is in flight is ignored rather than queued.
    if (locateState === 'locating') return;
    // Turning the map, or putting it back, takes no fix and leaves every sheet alone. Nothing may be awaited before this (iPhone).
    if (!retry && heading.press(isCentred())) return;
    if (backStateRef.current.flightBoardOpen) closeFlights(); // only this press: the launch-time locate and its refinements leave the board open
    closeStatusSheets(); // the same for the status sheet

    // An explicit press outranks a launch-time locate still in flight.
    autoLocatorRef.current?.interrupt();
    const pressSeq = pickSeqRef.current;
    const journeyAtPress = journeyOpenRef.current;
    let held = userLocationRef.current; // The dot this press may clear on failure; a pin placed since is not its to clear
    ownHubRef.current = null;
    centreGesture.setTouched(false); // a press starts untouched; a pan after the first fix counts (framing it clears the flag before that)
    // A late fix opens or refreshes only the hub this press opened, and never over a later pick or a trip.
    const mayApplyHub = () => mayApplyLocateHub({
      onTrip: onTripRef.current,
      journeyOpen: journeyOpenRef.current,
      picked: pickSeqRef.current !== pressSeq,
      ownHub: ownHubRef.current,
      selectedStation: selectedStationRef.current,
    });

    // No hub: a fix feeds only the dot and tracker, and only for a press made over a Journey that is still the same
    // one, which must stay put. Any other lost place drops the fix: nothing the viewer owns changes.
    let delivered = false;
    const applyFix = (found) => {
      const fix = { ...found, northUp: true }; // framing a press turns the map north up (#546)
      const may = mayApplyHub();
      // Every delivery after the first of this press (the exact fix, or the rough one again) leaves the hub and camera of a touched map alone
      const touched = delivered && centreGesture.getState().touched;
      delivered = true;
      const open = may && !touched;
      if (open || (journeyAtPress && journeyOpenRef.current && !onTripRef.current && pickSeqRef.current === pressSeq)) {
        applyUserLocation(fix, open, !touched);
        held = fix;
        if (open) enterCentreMode(fix);
      } else if (fix.isRefinement || touched) {
        moveDotOnly(fix, may);
      }
    };

    setLocateState('locating');

    // Always re-acquire rather than re-centring on the fix already held: a dot
    // that is twenty minutes old under a button that looks like it just worked
    // is exactly the lie the fade exists to prevent. `maximumAge` inside
    // locate() makes a repeat press within half a minute cheap anyway.
    const result = await locate({
      beforePrompt: android ? beforePrompt : undefined,
      onProgressiveFix: (interim) => {
        if (interim.status === 'located') {
          setLocateState('idle');
          applyFix(interim);
        }
      },
    });

    // A timeout goes back to idle rather than sticking on 'unavailable': it is
    // the one failure worth pressing again, and a crossed-out icon says the
    // opposite. Denied and unavailable are states of the device, not of the
    // attempt, so those persist until something changes.
    setLocateState(
      ['located', 'timeout', 'declined', 'servicesOff', 'outsideRegion'].includes(result.status) ? 'idle' : 'unavailable'
    );

    if (result.status === 'located') {
      applyFix(result);
    } else {
      if (userLocationRef.current === held) clearPin();
      setLocateNotice({
        text: describeLocateResult(result),
        _ts: Date.now(),
        outside: result.status === 'outsideRegion',
        // The apps can send the viewer straight to this app's permission page; a browser cannot.
        action: Capacitor.isNativePlatform() && result.status === 'denied' ? 'open-settings' : null,
      });
    }
  };

  handleLocateRef.current = handleLocate;

  // Holding the locate button clears the dot. The fix is a snapshot that goes
  // stale on its own — the fade says so — and once it has served its purpose
  // there was previously no way to take it off the map short of a reload.
  const handleHideLocation = () => {
    if (!userLocation) return;
    setUserLocation(null);
    setLocateState('idle');
    setLocateNotice({ text: t('app.locationHidden'), _ts: Date.now() });
  };

  // Auto-locate: the fix is requested at mount, in parallel with the network
  // sync, and held until the map is ready to frame it. Not in dashboard mode,
  // which is an ambient display with nobody to locate.
  const dashboardMode = mode === 'dashboard';
  useEffect(() => {
    if (dashboardMode) return undefined;
    ownGenRef.current = 0; // A new locator counts generations from 1 again
    const locator = createAutoLocator({
      isNative: Capacitor.isNativePlatform(),
      beforePrompt: android ? beforePrompt : undefined,
      onOutside: () => setLocateNotice({ text: t('locate.outsideRegion'), _ts: Date.now(), outside: true }),
      onRun: () => centreGesture.setTouched(false), // launch and resume start untouched; a pan or tap then ends the run (interrupt), so no touched refinement arrives
      onFix: (fix, gen) => {
        // A new run (resume) keeps its predecessor's hub only while that hub is still showing.
        if (gen !== ownGenRef.current) {
          ownGenRef.current = gen;
          if (selectedStationRef.current !== ownHubRef.current) ownHubRef.current = null;
        }
        const may = autoLocateMayAct({
          busStopOpen: Boolean(selectedBusStopRef.current),
          renfeOpen: Boolean(selectedRenfeStationRef.current),
          lineOpen: Boolean(activeBusLineRef.current),
          journeyOpen: journeyOpenRef.current,
          onTrip: onTripRef.current,
          selectedStation: selectedStationRef.current,
          ownHub: ownHubRef.current,
        });
        if (fix.isRefinement && !may) { moveDotOnly(fix, may); return; }
        if (!may) return;
        applyUserLocation(fix, true);
        // The launch fix behaves like a locate press: the first drag turns the hub into the centre pin.
        if (fix.status === 'located' && fix.coordinates) enterCentreMode(fix);
      },
    });
    autoLocatorRef.current = locator;
    if (mapReady) locator.setReady();
    locator.start();
    return () => {
      locator.stop();
      autoLocatorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardMode]);

  useEffect(() => {
    if (mapReady) autoLocatorRef.current?.setReady();
  }, [mapReady]);

  useEffect(() => {
    if (!locateNotice) return undefined;
    const id = setTimeout(() => setLocateNotice(null), LOCATE_NOTICE_MS);
    return () => clearTimeout(id);
  }, [locateNotice]);

  // Live tracking: once located, follow the viewer while the app is visible. The tracker (liveTracking.js) owns
  // cadence, gating and pausing; this wires its three outputs. Per fix: the dot only. Past ANCHOR_RECOMPUTE_M:
  // the nearest station, the walk-radius nodes and the "Where you're at" hub (all driven by `userLocation`,
  // whose `fetchedAt` is kept so the camera is not re-framed). No EMT request is made from here (ADR-0011).
  const describeRef = useRef(null);
  describeRef.current = describeLocateResult;
  if (!liveTrackerRef.current) {
    // Outside the map's region the dot stays where it was and the camera is not pulled there; a trip keeps every fix (#429).
    const outside = (fix) => !onTripRef.current && !isInNetworkRegion(fix.coordinates);
    liveTrackerRef.current = createLiveTracker({
      onStateChange: (state) => { if (state === 'resting') setFollowing(false); }, // the next press locates again
      onFix: (fix) => {
        if (outside(fix)) return;
        liveFixChannelRef.current.publish(fix);
      },
      onAnchor: (fix) => {
        if (outside(fix)) return;
        const nearest = findNearestStation(fix.coordinates);
        const inRange = nearest && nearest.distance <= NEAREST_STATION_RANGE_M;
        const prev = userLocationRef.current;
        if (!prev || prev.status !== 'located' || prev.isMapClick) return;
        const next = {
          ...prev,
          coordinates: fix.coordinates,
          accuracy: fix.accuracy,
          updatedAt: fix.updatedAt,
          nearestStation: inRange ? nearest.station : null,
          distance: inRange ? nearest.distance : null,
          isRefinement: false, // a walking update is not the exact fix: it never moves the camera
        };
        userLocationRef.current = next;
        setUserLocation(next);
        refreshGpsHub(next);
      },
      onError: (status) => {
        // Permission revoked or GPS lost: stop quietly, say why once through the existing notice.
        setFollowing(false);
        setLocateNotice({ text: describeRef.current({ status }), _ts: Date.now() });
      },
    });
  }
  useEffect(() => {
    const tracker = liveTrackerRef.current;
    let handle = null;
    let cleaned = false;
    if (Capacitor.isNativePlatform()) {
      Promise.resolve(CapApp.addListener('appStateChange', ({ isActive }) => tracker.setForeground(isActive)))
        .then((h) => {
          handle = h;
          if (cleaned) h?.remove?.(); // cleanup ran before the listener registered
        })
        .catch(() => {});
    }
    return () => {
      cleaned = true;
      tracker.stop();
      handle?.remove?.();
    };
  }, []);
  // Every way of ending the located state (hold-to-hide, closing the hub, dismissing GPS mode, dropping a ping)
  // clears `userLocation`; tracking ends with it.
  const liveEligible = Boolean(userLocation) && userLocation.status === 'located' && !userLocation.isMapClick;
  // The centre pin publishing itself keeps the camera on the dot, so it keeps `following`.
  useEffect(() => {
    if (!liveEligible && !userLocation?.centrePin) setFollowing(false);
  }, [liveEligible, userLocation]);
  // Heading-up ends with following (a hand, a pick, hide, rest). A Journey screen ends it in handleJourneyOpen.
  useEffect(() => {
    if (!following) heading.end();
  }, [following, heading.end]);
  useEffect(() => {
    if (mode === 'dashboard') setFollowing(false);
  }, [mode]);
  // A journey screen keeps the tracker alive whatever `userLocation` holds (#183); it stops when neither does.
  // On close the static GPS dot (centre.fix) takes the last live fix, so it does not jump back to the launch fix.
  const getFix = useJourneyTracking({
    tracker: liveTrackerRef.current,
    channel: liveFixChannelRef.current,
    journeyOpen,
    liveEligible: liveEligible || heading.on,
    userLocationRef,
    locateFix,
    onTrip,
    onClose: keepDot,
  });
  // Centre mode ends with the hub it belongs to (closed, hidden, GPS mode dismissed, or a station chosen from the map).
  useEffect(() => {
    if (shouldLeaveCentreMode({
      centreMode,
      userLocation,
      selectedStation,
      selectedBusStop,
      hasReturnContext,
    })) {
      setCentre(null);
    }
  }, [centreMode, userLocation, selectedStation, selectedBusStop, hasReturnContext]);
  const centrePinActive = isCentrePinActive({ centreMode, selectedStation, selectedBusStop, journeyOpen });
  // The GPS dot stays where the fix was while the pin (a Map Ping) has taken over `userLocation`.
  const gpsFix = centrePinActive && userLocation?.isMapClick ? centre?.fix ?? null : null;
  // Choosing a station or bus stop is the viewer steering the camera elsewhere (#95): stop following.
  useEffect(() => {
    if (selectedBusStop || (selectedStation && !isHubStation(selectedStation))) setFollowing(false);
  }, [selectedStation, selectedBusStop]);

  // Track the search field's focus for the chip row.
  useEffect(() => {
    const isSearch = (el) => Boolean(el?.closest?.('.search-bar-container')) && el.tagName === 'INPUT';
    const onIn = (e) => { if (isSearch(e.target)) setSearchFocused(true); };
    const onOut = (e) => { if (isSearch(e.target)) setSearchFocused(false); };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, []);

  // Prevent mobile browser User Agent from dragging/scrolling the UI viewport
  // when an input or textarea is actively being edited.
  useEffect(() => {
    return setupInputScrollDragPrevention();
  }, []);

  // With a side panel (from 820 px, or a sideways phone from 769) the locate button stands 12px left of whichever one is on top.
  // Over a bottom sheet (any sheet, however late its board mounts) the locate button and the map credit lift above the one on top.
  useEffect(() => watchSidePanelEdge(bottomStackRef, document, { lift: [bottomStackRef, mapCreditRef], onSide: setSheetSide }), []);

  // Android Back, in the app and on the website in Android browsers: peel one layer per press, leave last.
  const [backCloseAsk, setBackCloseAsk] = useState(null); // 'close-bus-stop' | 'close-station' waiting on End your trip?
  const [pickAsk, setPickAsk] = useState(null); // { run } waiting on End your trip?
  // Update check (GitHub APK only, not the Google Play build). The prompt waits until nothing else is on screen: no welcome, rationale,
  // modal, dashboard, search, sidebar, journey or trip, station or stop sheet, and the map is ready. The "Where you're at" sheet
  // does not count: the app opens with it.
  const idle = mapReady && !showWelcome && !rationale && !journeyOpen && !onTrip && !pickAsk && !backCloseAsk && !statusNetwork
    && !isFeedbackOpen && !isWhatsNewOpen && !isAppDownloadOpen && !isAboutOpen && mode !== 'dashboard'
    && !flightsOpen && !isSearchOpen && !isSidebarOpen && (!selectedStation || isGpsHub(selectedStation)) && !selectedBusStop && !selectedRenfeStation && !activeBusLine;
  const update = useAppUpdate({ enabled: updatesFromGitHub(), idle });
  const [inviteBack, setInviteBack] = useState(null); // "Not now" of the tester pop-up while it is open
  const [movedBack, setMovedBack] = useState(null); // and of the "site has moved" notice
  const backStateRef = useRef({});
  backStateRef.current = {
    onTrip: Boolean(journeyOverlay?.onTrip),
    rationale,
    rationaleOpen: Boolean(rationale),
    closeUpdate: () => update?.closeCard(),
    inviteOpen: Boolean(inviteBack),
    closeInvite: inviteBack,
    movedNoticeOpen: Boolean(movedBack),
    closeMovedNotice: movedBack,
    searchOpen: isSearchOpen,
    feedbackOpen: isFeedbackOpen,
    whatsNewOpen: isWhatsNewOpen,
    updateOpen: Boolean(update?.cardOpen),
    aboutOpen: isAboutOpen,
    welcomeVisible: showWelcome,
    flightBoardOpen: flightsOpen,
    dashboardMode: mode === 'dashboard',
    statusPanelOpen: Boolean(statusNetwork) || boardStatusOpen,
    sidebarOpen: isSidebarOpen,
    busStopOpen: Boolean(selectedBusStop),
    renfeOpen: Boolean(selectedRenfeStation),
    renfeTrainOpen: Boolean(selectedRenfeTrain),
    busLineOpen: Boolean(activeBusLine),
    busLineOnTop: Boolean(activeBusLine) && lineOnTop,
    stationOpen: Boolean(selectedStation),
    lineFilterActive: Array.isArray(activeLineFilter) && activeLineFilter.length > 0,
  };
  // One close function per sheet: its X and Android Back both call it (#189 N2).
  const closeBusStop = () => {
    setSelectedBusStop(null);
    if (restoreReturnContext()) return;
    if (userLocationRef.current?.isMapClick) {
      clearPin();
    }
  };
  const closeStation = () => {
    if (returnCtxRef.current && !isHubStation(selectedStation) && restoreReturnContext()) return;
    setReturnCtx(null);
    setSelectedStation(null);
    if (userLocationRef.current?.isMapClick || selectedStation?.isPin || selectedStation?.properties?.name === "Where you're at") {
      clearPin();
    }
  };
  const closeBusLine = () => setActiveBusLine(null);
  // Opening adds a history entry so Back closes the board; a board opened by a reload or a link has none to go back to, so the parameter is taken out in place.
  // Safari does not focus a button on a tap, so the board cannot find its opener by the focus: the app keeps the button and gives the focus back after any close.
  const flightOpenerRef = useRef(null);
  const flightBackingRef = useRef(false); // a history.back() is on its way: a second close (a fast double Back) must not go back again
  useEffect(() => {
    if (flightsOpen) return undefined;
    const opener = flightOpenerRef.current;
    flightOpenerRef.current = null;
    if (opener?.isConnected) opener.focus();
    return undefined;
  }, [flightsOpen]);
  // Where the menu would cover the panel (ADR-0031 keeps it open beside the panel on wide windows), an action that opens a board closes it (#409). Called by the action, so it also works when the board is already open.
  const closeMenuOverPanel = () => { if (menuCoversPanel(...currentWindow())) setIsSidebarOpen(false); };
  const openFlights = (e) => {
    closeStatusSheets(); // opening the board: a status sheet would lie over it
    closeMenuOverPanel();
    flightOpenerRef.current = e?.currentTarget ?? document.activeElement;
    retryFlightBoard();
    flightBackingRef.current = false;
    if (backStateRef.current.flightBoardOpen) return; // already open: one history entry is enough
    reportUsage('feature_open', { feature: 'flight_board' }); // a button, not the ?mode=flights that a reload or a link restores
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'flights');
    window.history.pushState({ flightBoard: true }, '', url);
    setFlightsOpen(true);
  };
  const onOpenFlights = flightBoardOn() && !flightsOff ? openFlights : undefined;
  // A quick button replaces the sheet on screen, so one swipe leaves only the map; a running Journey stays mounted under the new sheet.
  const replaceSheets = () => {
    if (journeyOpen || onTrip) return;
    registerPick();
    setReturnCtx(null);
    setSelectedStation(null);
    setSelectedBusStop(null);
    setSelectedRenfeStation(null);
    setSelectedRenfeTrain(null);
    setActiveBusLine(null);
    if (userLocationRef.current?.isMapClick) clearPin();
  };
  const openQuickFlights = onOpenFlights && ((e) => {
    if (!backStateRef.current.flightBoardOpen) replaceSheets();
    onOpenFlights(e);
  });
  const openStatus = (n) => {
    if (n && !statusNetwork) {
      replaceSheets();
      if (backStateRef.current.flightBoardOpen) closeFlights();
      flightOpenerRef.current = null; // the board's focus effect must not take the focus from the status sheet
    }
    if (n) closeMenuOverPanel();
    setStatusNetwork(n);
  };
  // A link or bookmark with ?mode=flights on a device where the board is turned off: the parameter has no meaning, so it leaves the address (the others stay).
  useEffect(() => {
    if (flightBoardOn()) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('mode') !== 'flights') return;
    url.searchParams.delete('mode');
    window.history.replaceState(window.history.state, '', url);
  }, []);
  const closeFlights = () => {
    if (window.history.state?.flightBoard) {
      if (!flightBackingRef.current) { flightBackingRef.current = true; window.history.back(); }
      setFlightsOpen(false); // or the sheet would come back for a moment after its dismiss animation
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    window.history.replaceState(window.history.state, '', url);
    setFlightsOpen(false);
  };
  const runBackClose = (action) => (action === 'close-bus-stop' ? closeBusStop() : action === 'close-renfe' ? closeRenfeStation() : closeStation());
  // Trip guard: map taps are ignored on a trip; search picks ask "End your trip?" first.
  const guarded = (source, fn) => (...args) =>
    guardTrip({ onTrip, source, action: () => fn(...args), ask: (run) => setPickAsk({ run }) });
  // The journey runs in the metro station's sheet, at the terminal, because that sheet owns the trip guards.
  const navigateToAirport = guarded('ui', () => handleSelectStation({ ...AEROPORT, navigate: true }));
  // The centre pin republishes its own position; that is not a tap.
  const mapSelectStation = (station, options, ctx) =>
    options?.centrePin ? handleSelectStation(station, options, ctx) : guarded('map', handleSelectStation)(station, options, ctx);
  const runBackCloseRef = useRef(runBackClose);
  runBackCloseRef.current = runBackClose;
  const handleBackRef = useRef();
  handleBackRef.current = () => {
    const st = backStateRef.current;
    const active = document.activeElement;
    // A focused field is no layer: it loses the focus and the same press goes on (Android has closed its keyboard by itself).
    // Its suggestion list is one: the blur closes it, and that is all this press does.
    if (active?.tagName === 'INPUT' || active?.tagName === 'TEXTAREA') {
      const listOpen = active.dataset.listOpen === 'true';
      active.blur();
      if (listOpen) return;
    }
    if (!st.rationale && !st.inviteOpen && !st.movedNoticeOpen && !window.dispatchEvent(new Event(END_TRIP_BACK, { cancelable: true }))) return; // an open End your trip? answers first
    const action = resolveBackAction(st);
    switch (action) {
      case 'close-invite': st.closeInvite(); break;
      case 'close-moved-notice': st.closeMovedNotice(); break;
      case 'decline-rationale': st.rationale.resolve(false); setRationale(null); break;
      case 'close-feedback': setIsFeedbackOpen(false); break;
      case 'close-whats-new': handleCloseWhatsNew(); break;
      case 'close-update': st.closeUpdate(); break;
      case 'close-about': if (window.dispatchEvent(new Event(ABOUT_BACK, { cancelable: true }))) setIsAboutOpen(false); break;
      case 'dismiss-welcome': setShowWelcome(false); break;
      case 'close-flight-board': if (window.dispatchEvent(new Event(FLIGHT_BACK, { cancelable: true }))) closeFlights(); break;
      case 'exit-dashboard': selectModeRef.current('map'); break;
      case 'close-search': setIsSearchOpen(false); break;
      case 'close-status-panel': closeBoardStatus(); setStatusNetwork(null); break;
      case 'close-sidebar': setIsSidebarOpen(false); break;
      case 'close-bus-stop': case 'close-station': case 'close-renfe':
        if (!window.dispatchEvent(new Event(JOURNEY_BACK, { cancelable: true }))) break; // the planner goes one step first
        if (st.onTrip) setBackCloseAsk(action); else runBackCloseRef.current(action);
        break;
      case 'close-renfe-train': setSelectedRenfeTrain(null); break;
      case 'close-bus-line': setActiveBusLine(null); break;
      case 'clear-filter': setActiveLineFilter([]); break;
      default: if (android) CapApp.minimizeApp(); // not exitApp: the app stays alive, so the next start shows the same map
    }
  };
  useEffect(() => {
    if (!android) return undefined;
    let handle = null;
    let cancelled = false;
    CapApp.addListener('backButton', () => handleBackRef.current()).then((h) => {
      if (cancelled) h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      handle?.remove();
    };
  }, [android]);

  // The website has one CloseWatcher while a layer is open and none otherwise, so Back still leaves the site then. The welcome screen is no layer.
  const watcherRef = useRef(null);
  const dropWatcher = () => {
    watcherRef.current?.destroy();
    watcherRef.current = null;
  };
  const syncWatcher = () => {
    if (!isAndroidWebWithBack()) return;
    const st = backStateRef.current;
    if (st.welcomeVisible || resolveBackAction(st) === 'exit') return dropWatcher();
    if (watcherRef.current) return;
    const watcher = new window.CloseWatcher();
    watcher.onclose = () => {
      watcherRef.current = null;
      // Rendered and watched again at once: a fast second Back must not fall between two watchers. An inner step renders nothing here.
      flushSync(() => handleBackRef.current());
      syncWatcher();
    };
    watcherRef.current = watcher;
  };
  useEffect(syncWatcher);
  // A page left with a live watcher makes Chrome (133) ignore the watchers of every later page in that tab (#488).
  useEffect(() => {
    window.addEventListener('pagehide', dropWatcher);
    window.addEventListener('pageshow', syncWatcher); // from the back/forward cache, with its sheets still open
    return () => {
      window.removeEventListener('pagehide', dropWatcher);
      window.removeEventListener('pageshow', syncWatcher);
      dropWatcher();
    };
  }, []);

  const handleSelectLine = (lineId) => {
    // null clears selection
    if (!lineId) return setActiveLineFilter([]);
    setActiveLineFilter((prev) => {
      if (!Array.isArray(prev)) prev = [];
      if (prev.includes(lineId)) return prev.filter(l => l !== lineId);
      return [...prev, lineId];
    });
  };

  const selectMode = (next) => {
    const url = new URL(window.location.href);
    if (next === 'dashboard') url.searchParams.set('mode', 'dashboard');
    else url.searchParams.delete('mode');
    window.history.replaceState({}, '', url);
    setFlightsOpen(false);
    setMode(next);
  };

  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;

  // Back and forward have to land on the mode the URL names, or a bookmarked
  // dashboard stops being a reliable place to return to.
  useEffect(() => {
    const onPopState = () => {
      flightBackingRef.current = false;
      setMode(readMode());
      if (readFlights()) retryFlightBoard();
      setFlightsOpen(readFlights());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (mode === 'dashboard') {
    return (
      <div className="app-container">
        {showWelcome && (
          <WelcomeScreen ready onComplete={() => setShowWelcome(false)} />
        )}
        <DashboardBoard
          theme={theme}
          onExit={() => selectMode('map')}
          onOpenAbout={() => { setAboutSection(null); setIsAboutOpen(true); }}
        />
        <AboutModal
          isOpen={isAboutOpen}
          onClose={() => setIsAboutOpen(false)}
          onOpenWhatsNew={openWhatsNewFromAbout}
        />
        {isWhatsNewOpen && <WhatsNewModal isOpen onClose={handleCloseWhatsNew} />}
      </div>
    );
  }

  return (
    <div className={`app-container${isSidebarOpen ? ' menu-open' : ''}`}>
      {showWelcome && (
        <WelcomeScreen ready={mapReady} onComplete={() => setShowWelcome(false)} />
      )}
      {/* Full-screen interactive map */}
      <MapView
        theme={theme}
        selectedStation={selectedStation}
        onSelectStation={mapSelectStation}
        onOpenFlights={onOpenFlights}
        activeLineFilter={activeLineFilter}
        hoverLine={hoverLine}
        userLocation={userLocation}
        onReady={(readyMap) => { setMapReady(true); setMap(readyMap ?? null); }}
        onUserInteract={() => { autoLocatorRef.current?.interrupt(); heading.end(); setFollowing(false); }}
        liveFixChannel={liveFixChannelRef.current}
        following={following}
        centrePinActive={centrePinActive}
        gpsFix={gpsFix}
        journeyOverlay={journeyOverlay}
        journeyRecenter={journeyRecenter}
        selectedBusStop={selectedBusStop}
        onSelectBusStop={guarded('map', handleSelectBusStop)}
        selectedRenfeStation={selectedRenfeStation}
        onSelectRenfeStation={guarded('map', handleSelectRenfeStation)}
        onSelectRenfeTrain={guarded('map', handleSelectRenfeTrain)}
        onRenfeTrains={selectedRenfeTrain ? setRenfeTrains : null /* polls reach App only while a train panel is open: no App re-render every 30 s */}
        busLineRoutes={activeBusLine?.routes}
      />

      {/* Collapsible Sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        onToggleSidebar={handleToggleSidebar}
        onClose={() => setIsSidebarOpen(false)}
        onOpenAbout={(section = null) => { setAboutSection(section); setIsAboutOpen(true); }}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onOpenDashboard={guarded('ui', () => { reportUsage('feature_open', { feature: 'dashboard' }); selectMode('dashboard'); })}
        onOpenAppDownload={() => setIsAppDownloadOpen(true)}
        update={update}
        fontSize={fontSize}
        onSelectFontSize={handleSelectFontSize}
        themeMode={themeMode}
        onSelectTheme={handleSelectTheme}
      />

      {/* Top Navigation Bar: Sidebar Toggle Button + Search Toggle Button */}
      <div ref={topBarRef} className={`top-bar-container ${isSidebarOpen ? 'sidebar-open' : 'sidebar-collapsed'}`}>
        <button
          onClick={handleToggleSidebar}
          className="sidebar-toggle-btn glass-panel"
          title={isSidebarOpen ? t('app.closeSidebar') : t('app.openSidebar')}
          aria-label={isSidebarOpen ? t('app.closeSidebar') : t('app.openSidebar')}
        >
          <AppBadge size={32} bare />
          {update?.version && <span className="update-dot" aria-hidden="true" />}
        </button>
        <button
          type="button"
          ref={searchBtnRef}
          onClick={() => { closeStatusSheets(); if (!isSearchOpen) closeMenuOverPanel(); setIsSearchOpen((prev) => !prev); }}
          className={`pressable search-field glass-panel ss-search ${isSearchOpen ? 'active' : ''}`}
          title={t('searchBar.ariaLabel')}
          aria-label={t('searchBar.placeholder')}
          aria-expanded={isSearchOpen}
        >
          <Search size={20} aria-hidden="true" />
        </button>
        <QuickAccess onOpenFlights={openQuickFlights} onSelectRenfe={guarded('ui', (st) => { setStatusNetwork(null); closeMenuOverPanel(); handleSelectRenfeStation({ ...st, expanded: true }); })}>
          {serviceStatusOn() && <ServiceStatusBar open={statusNetwork} setOpen={openStatus} />}
        </QuickAccess>
      </div>

      {/* Search Overlay Modal */}
      {isSearchOpen && (
        <div className={`search-overlay ${isSidebarOpen ? 'sidebar-open' : 'sidebar-collapsed'}`} role="dialog" ref={trapFocus} tabIndex={-1} aria-modal="true" aria-label={t('searchBar.ariaLabel')}>
          <div className="search-backdrop" onClick={() => setIsSearchOpen(false)} />
          <div
            className="search-bar-container glass-panel"
            style={{ padding: '8px 14px', display: 'flex', gap: '10px', alignItems: 'center' }}
          >
            <SearchBar
              autoFocus
              onSelectStation={guarded('ui', handleSelectStation)}
              onSelectLine={handleSelectLine}
              selectedStation={selectedStation}
              onSelectBusLine={guarded('ui', handleSearchBusLine)}
              onSelectBusStop={guarded('ui', handleSelectBusStop)}
              onSelectRenfeStation={guarded('ui', (st) => { setStatusNetwork(null); handleSelectRenfeStation(st); })}
              onClose={() => setIsSearchOpen(false)}
            />
            <button
              type="button"
              onClick={() => setIsSearchOpen(false)}
              className="search-close-btn"
              title={t('searchBar.closeTitle')}
              aria-label={t('searchBar.closeTitle')}
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}


      {/* On a retired address (Netlify, workers.dev): ask the visitor to move to xarxa.net */}
      {!showWelcome && <MovedNotice onBackChange={setMovedBack} />}

      {/* Website only: invites visitors to test the Android app */}
      <BetaInvite ready={mapReady} idle={idle && !searchFocused && !selectedRenfeTrain} requested={isAppDownloadOpen} onClose={() => setIsAppDownloadOpen(false)} onBackChange={setInviteBack} />

      {/* One dismissible chip per active Line filter */}
      {!isSearchOpen && !searchFocused && activeLineFilter.length > 0 && (
        <div className={`hub-chips-container ${isSidebarOpen ? 'sidebar-open' : 'sidebar-collapsed'}`}>
          <HubChips
            activeLines={activeLineFilter}
            onClearLine={handleSelectLine}
          />
        </div>
      )}

      {/* What the locate button found, or why it found nothing */}
      <div className="notice-stack">
        {locateNotice && locateNotice.action && (
          <div className="locate-notice md-snackbar glass-panel" role="status">
            <span className="md-snackbar-text">{locateNotice.text}</span>
            <button
              type="button"
              className="md-snackbar-action hit-area"
              onClick={() => {
                setLocateNotice(null);
                openAppSettings();
              }}
            >
              {t('locate.openSettings')}
            </button>
          </div>
        )}
        {locateNotice && !locateNotice.action && (
          <button
            className="locate-notice glass-panel"
            onClick={() => setLocateNotice(null)}
            title={t('app.dismissTitle')}
          >
            {locateNotice.text}
          </button>
        )}

        {networkNotice && !regionDismissed && !locateNotice?.outside && ( // the answer to the viewer's own press first, so the two never stack
          <button
            className={`region-notice ${networkNotice === 'outsideSpain' ? '' : 'region-notice-network'}`}
            role="status"
            onClick={() => setRegionDismissed(true)}
            title={t('app.dismissTitle')}
            aria-label={networkNoticeText}
          >
            {networkNoticeText}
          </button>
        )}

        {trainRefused && !refusalDismissed && (
          <button
            className="locate-notice refusal-notice glass-panel"
            role="status"
            onClick={() => setRefusalDismissed(true)}
            title={t('app.trainApiRefusedLong')}
            aria-label={t('app.trainApiRefusedLong')}
          >
            {t('app.trainApiRefused')}
          </button>
        )}
      </div>

      {/* One column, bottom right: the walking box above the locate button,
          lifted over the sheet in portrait and set beside it in landscape */}
      <div
        ref={bottomStackRef}
        className="bottom-stack"
        data-sheet={sheetSide}
      >
        <NorthButton map={map} onPress={heading.end} />
        <ZoomButtons map={map} onPress={heading.end} />
        <LocateButton
          state={heading.waiting ? 'locating' : locateState}
          showingLocation={Boolean(userLocation)}
          mode={heading.on ? 'headingUp' : heading.available && isCentred() ? 'centred' : undefined}
          onLocate={handleLocate}
          onHide={handleHideLocation}
        />
      </div>

      <a ref={mapCreditRef} className="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
        aria-label={t('mapCredit.label')}>{t('mapCredit.text')}</a>

      {/* Station Focus panel — right in landscape, bottom in portrait */}
      {selectedStation && (
        <StationPanel
          key={stationPanelKey(selectedStation)}
          station={selectedStation}
          theme={theme}
          onClose={closeStation}
          onSelectFeederStop={handleSelectBusStopFromHub}
          onSelectStation={handleSelectStationFromHub}
          onSelectRenfeStation={handleSelectRenfeStationFromHub}
          onOpenFlights={onOpenFlights}
          userLocation={userLocation}
          getFix={getFix}
          liveFixChannel={liveFixChannelRef.current}
          onJourneyOverlayChange={setJourneyOverlay}
          onJourneyOpenChange={handleJourneyOpen}
          isPin={Boolean(
            selectedStation?.isPin ||
            selectedStation?.properties?.isPin ||
            selectedStation?.properties?.name === 'Map Ping' ||
            selectedStation?.properties?.name === "Where you're at"
          )}
        />
      )}

      {/* Bus Line Inspector Card (Variant B & C) */}
      {activeBusLine && (
        <BusLineInspector
          line={activeBusLine}
          onClose={closeBusLine}
          onSelectStop={handleSelectBusStop}
        />
      )}

      {/* Bus Stop Board (Variant B & C) */}
      {selectedBusStop && (
        <BusStopBoard
          stop={selectedBusStop}
          theme={theme}
          onClose={closeBusStop}
          userLocation={userLocation}
          getFix={getFix}
          liveFixChannel={liveFixChannelRef.current}
          onJourneyOverlayChange={setJourneyOverlay}
          onJourneyOpenChange={handleJourneyOpen}
          onSelectLine={(lineId, network) => {
            if (network === 'metrobus') {
              openMetrobusLine(lineId);
              return;
            }
            const found = getRealBusLines().find(l => l.id.toLowerCase() === String(lineId).toLowerCase());
            if (found) handleSelectBusLine(found);
          }}
        />
      )}

      {selectedRenfeTrain && <RenfeTrainPanel key={selectedRenfeTrain} tripId={selectedRenfeTrain} trains={renfeTrains} onClose={() => setSelectedRenfeTrain(null)} />}
      {selectedRenfeStation && (
        <RenfeStationBoard key={selectedRenfeStation.id} station={selectedRenfeStation} theme={theme} onClose={closeRenfeStation} userLocation={userLocation} getFix={getFix} liveFixChannel={liveFixChannelRef.current} onJourneyOverlayChange={setJourneyOverlay} onJourneyOpenChange={handleJourneyOpen} />
      )}

      {rationale && (
        <LocationRationale
          onAllow={() => answerRationale(true)}
          onDecline={() => answerRationale(false)}
        />
      )}

      {/* Feedback & Support Modal */}
      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
        onOpenPrivacy={() => { setIsFeedbackOpen(false); setAboutSection('privacy'); setIsAboutOpen(true); }}
      />

      {/* What's New Popout Modal */}
      {pickAsk && (
        <EndTripDialog
          onKeep={() => setPickAsk(null)}
          onEnd={() => {
            const { run } = pickAsk;
            // Flushed, so the sheet is gone before the pick runs: picking the station the trip runs in must not keep the old sheet and its trip.
            flushSync(() => {
              setPickAsk(null);
              setSelectedStation(null);
              setSelectedBusStop(null);
              setSelectedRenfeStation(null);
              setJourneyOverlay(null); // the closed sheet reports the end of its trip only later
              if (userLocationRef.current?.isMapClick || isHubStation(selectedStationRef.current)) clearPin();
            });
            run();
          }}
        />
      )}
      {backCloseAsk && (
        <EndTripDialog
          onKeep={() => setBackCloseAsk(null)}
          onEnd={() => { const a = backCloseAsk; setBackCloseAsk(null); runBackClose(a); }}
        />
      )}
      {isWhatsNewOpen && (
        <WhatsNewModal
          isOpen
          onClose={handleCloseWhatsNew}
          onOpenFeedback={handleContactAuthorFromWhatsNew}
        />
      )}

      {update?.cardOpen && (
        <UpdateCard version={update.version} installed={update.installed} onClose={update.closeCard} />
      )}

      {flightsOpen && (
        <BoardSheet onClose={closeFlights} className="flight-board" label={t('flights.name')} title={t('flights.title')} meta="VLC" mark={<AirportMark size={34} data-testid="station-header-icon" style={{ marginRight: -2 }} />} closeLabel={t('flights.close')} action={<GetMeHereButton onClick={navigateToAirport} />}>
          <Suspense fallback={<FlightNotice textKey="flights.loading" />}><FlightBoard theme={theme} /></Suspense>
        </BoardSheet>
      )}

      {/* About, Legal & Licenses Modal */}
      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
        section={aboutSection}
        onOpenWhatsNew={openWhatsNewFromAbout}
      />
    </div>
  );
}

export default App;
