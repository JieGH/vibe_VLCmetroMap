// @vitest-environment jsdom
// The Flight Board in App (#303): two ways in, ?mode=flights with Back, forward and reload, the switches, and nothing else is disturbed.
import React, { useEffect } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, back: null, mounts: 0, sheetMounts: 0, stationEscapes: 0 }));

vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async (_, fn) => { h.back = fn; return { remove() {} }; }), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./utils/platform', async (orig) => ({ ...(await orig()), isAndroid: () => true }));
vi.mock('./components/MapView', () => {
  const MapStub = (p) => { Object.assign(h, { map: p }); useEffect(() => { h.mounts += 1; }, []); return <div data-testid="map" />; };
  return { default: MapStub };
});
vi.mock('./components/StationPanel', async (orig) => ({
  ...(await orig()), // the Flight Board's sheet takes its heights from here
  // Its own state and its mounts stand for the Journey and the panel's former state, which a remount would lose.
  default: function SheetStub(p) {
    h.sheet = p;
    const [taps, setTaps] = React.useState(0);
    useEffect(() => { h.sheetMounts += 1; }, []);
    useEffect(() => { // like the real sheet: Escape closes it unless something else used the key
      const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) h.stationEscapes += 1; };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, []);
    return <div data-testid="station-sheet"><button onClick={() => setTaps((n) => n + 1)}>taps {taps}</button>{p.onOpenFlights && <button onClick={p.onOpenFlights}>panel-flights</button>}</div>;
  },
}));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div data-testid="sidebar" data-open={String(p.isOpen)}>
      <button onClick={p.onToggleSidebar}>toggle-sidebar</button>
    </div>
  ),
}));
const FLIGHT_BACK = 'flightboard:back';
vi.mock('./components/FlightBoard', () => ({
  // A board with one layer of its own, an open flight, that takes a Back press first like the real one.
  default: function BoardStub(p) {
    const [flight, setFlight] = React.useState(false);
    useEffect(() => {
      if (!flight) return undefined;
      const onBack = (e) => { e.preventDefault(); setFlight(false); };
      window.addEventListener(FLIGHT_BACK, onBack);
      return () => window.removeEventListener(FLIGHT_BACK, onBack);
    }, [flight]);
    return <div data-testid="board"><button onClick={() => setFlight(true)}>open-flight</button>{flight && <p>flight-open</p>}</div>;
  },
}));
vi.mock('./components/DashboardBoard', () => ({ default: () => <div data-testid="dashboard" /> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./components/ServiceStatusBar', () => ({ // the bar's button and its sheet, as the app drives them
  default: ({ open, setOpen }) => <><button onClick={() => setOpen(open ? null : 'renfe')}>status</button>{open && <div data-testid="status-sheet" />}</>,
}));
vi.mock('./components/RenfeStationBoard', () => ({ default: ({ station }) => <div data-testid="renfe-board" data-expanded={String(Boolean(station.expanded))} /> }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: () => ({ start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }) }));
vi.mock('./services/liveTracking', () => ({
  createLiveTracker: () => ({ start() {}, stop() {}, setForeground() {} }),
  createLiveFixChannel: () => ({ publish() {}, get: () => null, subscribe: () => () => {} }),
}));
vi.mock('./services/userLocation', () => ({ locate: () => new Promise(() => {}), findNearestStation: () => null, NEAREST_STATION_RANGE_M: 450 }));
vi.mock('./services/arrivalStore', () => ({ default: { subscribe: () => () => {}, isApiRefused: () => false } }));
vi.mock('./services/trainPositionEngine', () => ({ default: { getLiveVehiclesFromMemory: () => [] } }));
vi.mock('./services/regionCheck', () => ({ startRegionCheck() {} }));
vi.mock('./services/apiTroubleWatch', () => ({ watchApiTrouble: () => () => {} }));
vi.mock('./services/useNetworkNotice', () => ({ useNetworkNotice: () => null }));
vi.mock('./utils/telemetry', () => ({ setupIncidentReporting() {}, reportNormalUserVisit() {}, reportStationAccess() {}, reportApiTrouble() {}, reportUsage() {}, usageStopName: (s) => s?.name ?? null, usageLineName: (l) => l?.id ?? null }));
vi.mock('./utils/chunkReload', () => ({ isChunkLoadError: () => false, reloadOnceForNewBuild: () => false, setupChunkErrorRecovery() {} }));

import App from './App';
import { resetFlightBoardSwitch } from './utils/flightBoardSwitch';
import { setFlightBoardOff } from './services/flightBoardOff';
import { openBoardStatus, useBoardStatusOpen } from './services/boardStatus';

const AEROPORT = { properties: { name: 'Aeroport', lines: [] }, geometry: { type: 'Point', coordinates: [-0.47, 39.49] } };
const act0 = (fn) => act(async () => { await fn(); });
const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetFlightBoardSwitch(); };
const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };
const board = () => screen.queryByTestId('board');
const closeBoard = () => act0(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' })); await new Promise((r) => setTimeout(r, 320)); }); // 280 ms dismiss animation

beforeEach(() => {
  h.map = null; h.sheet = null; h.back = null; h.mounts = 0; h.sheetMounts = 0; h.stationEscapes = 0;
  localStorage.clear();
  open('');
  act(() => setFlightBoardOff(false));
});
afterEach(cleanup);

describe('the ways in', () => {
  it('opens from the menu, puts ?mode=flights in the address and keeps the other parameters', async () => {
    open('?lang=ca');
    await renderApp();
    expect(board()).toBeNull();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    expect(board()).not.toBeNull();
    expect(window.location.search).toBe('?lang=ca&mode=flights');
  });

  it('closes with Back and the address loses only mode, and forward opens it again', async () => {
    open('?lang=ca');
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(window.location.search).toBe('?lang=ca');
    await act0(async () => { window.history.forward(); await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).not.toBeNull();
  });

  it('opens from ?mode=flights on load (a reload), and its close button takes only mode out of the address', async () => {
    open('?mode=flights&lang=ca');
    await renderApp();
    expect(board()).not.toBeNull();
    await closeBoard();
    expect(board()).toBeNull();
    expect(window.location.search).toBe('?lang=ca');
  });

  it('the Nav button on the board closes it and opens the metro station Aeroport with the journey asked for', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => fireEvent.click(screen.getByRole('button', { name: 'Navigate' })));
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(h.sheet.station.properties.name).toBe('Aeroport');
    expect(h.sheet.station.navigate).toBe(true);
  });

  it('opens from the panel of the metro station Aeroport and leaves the panel and the map as they are', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    const mounts = h.mounts;
    await act0(() => fireEvent.click(screen.getByText('panel-flights')));
    expect(board()).not.toBeNull();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    await closeBoard();
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(h.mounts).toBe(mounts);
  });

  it('closes with Android Back before the menu or the sheets', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => h.back());
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
  });

  it('goes back once when Back is pressed twice before the first close has landed', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    const back = vi.spyOn(window.history, 'back');
    await act0(async () => { h.back(); h.back(); await new Promise((r) => setTimeout(r, 20)); });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
    expect(board()).toBeNull();
  });

  it('lets the board use an Android Back press for its own layers, and closes only when it did not', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    const layer = (e) => e.preventDefault();
    window.addEventListener(FLIGHT_BACK, layer);
    await act0(() => h.back());
    window.removeEventListener(FLIGHT_BACK, layer);
    expect(board()).not.toBeNull();
    await act0(() => h.back());
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
  });

  it('with a flight open, Android Back closes the flight first (App asks the board), and the next press closes the board', async () => {
    open('?lang=ca');
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => fireEvent.click(screen.getByText('open-flight')));
    await act0(() => h.back());
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText('flight-open')).toBeNull();
    expect(board()).not.toBeNull();
    expect(window.location.search).toBe('?lang=ca&mode=flights');
    await act0(() => h.back());
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(window.location.search).toBe('?lang=ca');
  });

  it('a close that never landed does not stop the next opening from going back', async () => {
    await renderApp();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {}); // the history step never happens
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => h.back());
    expect(back).toHaveBeenCalledTimes(1);
    await act0(() => h.back());
    expect(back).toHaveBeenCalledTimes(1); // still on its way: a second press does not go back again
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]'))); // opened again: a new step, a new chance
    await act0(() => h.back());
    expect(back).toHaveBeenCalledTimes(2);
    back.mockRestore();
  });

  it('returns to the Aeroport panel as it was, with the focus on the button that opened the board', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    await act0(() => fireEvent.click(screen.getByText('taps 0')));
    const opener = screen.getByText('panel-flights');
    expect(document.activeElement).not.toBe(opener); // Safari does not focus a button on a tap
    await act0(() => fireEvent.click(opener));
    await closeBoard();
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(screen.getByText('taps 1')).toBeTruthy();
    expect(h.sheetMounts).toBe(1);
    expect(document.activeElement).toBe(screen.getByText('panel-flights'));
  });

  it('does not end or reset a running trip by opening and closing the board', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    const trip = { journey: { id: 'j1' }, view: 'trip', onTrip: true };
    await act0(() => { h.sheet.onJourneyOpenChange(true); h.sheet.onJourneyOverlayChange(trip); });
    expect(h.map.journeyOverlay).toBe(trip);
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    expect(board()).not.toBeNull();
    await act0(() => h.back()); // Android Back: closes the board, does not ask to end the trip
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(h.map.journeyOverlay).toBe(trip);
    expect(screen.queryByText(/end your trip/i)).toBeNull();
    expect(h.sheetMounts).toBe(1);
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await closeBoard();
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(h.map.journeyOverlay).toBe(trip);
    expect(h.sheetMounts).toBe(1);
  });

  it('keeps ?mode=dashboard working', async () => {
    open('?mode=dashboard');
    await renderApp();
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    expect(board()).toBeNull();
  });
});

describe('the board is a sheet over a usable map', () => {
  const settle = () => act0(async () => { await new Promise((r) => setTimeout(r, 320)); });

  it('opening it twice pushes one history entry', async () => {
    await renderApp();
    const push = vi.spyOn(window.history, 'pushState');
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
    expect(board()).not.toBeNull();
  });

  it('closes when a station is picked, and takes its parameter out of the address', async () => {
    open('?lang=ca');
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    await settle();
    expect(board()).toBeNull();
    expect(window.location.search).toBe('?lang=ca');
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
  });

  it('closes when the locate button is pressed', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => fireEvent.click(screen.getByText('locate')));
    await settle();
    expect(board()).toBeNull();
  });

  it('stays open when the centre pin republishes its own position', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    await act0(() => h.map.onSelectStation(AEROPORT, { centrePin: true }, undefined));
    await settle();
    expect(board()).not.toBeNull();
  });

  it('closes the menu on a narrow screen when it opens, because the menu would cover the sheet', async () => {
    const width = window.innerWidth;
    try {
      window.innerWidth = 500;
      await renderApp();
      await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
      expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
      await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
      expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
    } finally { window.innerWidth = width; }
  });

  it('takes Escape for itself: the station sheet under it does not close, and the board does', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    await act0(() => fireEvent.click(screen.getByText('panel-flights')));
    await act0(() => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    await settle();
    expect(h.stationEscapes).toBe(0);
    expect(board()).toBeNull();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    await act0(() => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    expect(h.stationEscapes).toBe(1); // with the board gone, Escape is the sheet's again
  });
});

describe('the airport quick button in the top bar', () => {
  const airportBtn = () => document.querySelector('.quick-access button[aria-label="Airport flights"]');

  it('opens the board, and MapView gets the same callback for its marker', async () => {
    await renderApp();
    expect(typeof h.map.onOpenFlights).toBe('function');
    await act0(() => fireEvent.click(airportBtn()));
    expect(board()).not.toBeNull();
  });

  it('is gone when the board is off by ?flightBoard=0 and by the server switch, and the Renfe quick buttons stay', async () => {
    open('?flightBoard=0');
    await renderApp();
    expect(airportBtn()).toBeNull();
    expect(h.map.onOpenFlights).toBeUndefined();
    expect(document.querySelectorAll('.quick-access button').length).toBeGreaterThan(0);
    cleanup();
    localStorage.clear(); // ?flightBoard=0 is remembered on the device
    open('');
    await renderApp();
    expect(airportBtn()).not.toBeNull();
    await act0(() => setFlightBoardOff(true));
    expect(airportBtn()).toBeNull();
  });
});

describe('the quick buttons replace the sheet on screen', () => {
  const airportBtn = () => document.querySelector('.quick-access button[aria-label="Airport flights"]');
  const trip = { journey: { id: 'j1' }, view: 'trip', onTrip: true };

  it('the Airport button closes an open station sheet', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    await act0(() => fireEvent.click(airportBtn()));
    expect(board()).not.toBeNull();
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });

  it('with a Journey open, the sheet stays mounted under the Airport button, as it does under the Status button', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    await act0(() => { h.sheet.onJourneyOpenChange(true); h.sheet.onJourneyOverlayChange(trip); });
    await act0(() => fireEvent.click(airportBtn()));
    expect(board()).not.toBeNull();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(h.sheetMounts).toBe(1);
    await act0(() => fireEvent.click(screen.getByText('status')));
    expect(board()).toBeNull();
    expect(screen.getByTestId('status-sheet')).toBeTruthy();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(h.sheetMounts).toBe(1);
  });

  it('the Status button closes an open station sheet', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    await act0(() => fireEvent.click(screen.getByText('status')));
    expect(screen.getByTestId('status-sheet')).toBeTruthy();
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });

  it('the Status sheet and the Flight Board are never open together, in either order', async () => {
    await renderApp();
    await act0(() => fireEvent.click(airportBtn()));
    await act0(() => fireEvent.click(screen.getByText('status')));
    await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(board()).toBeNull();
    expect(screen.getByTestId('status-sheet')).toBeTruthy();
    await act0(() => fireEvent.click(airportBtn()));
    expect(board()).not.toBeNull();
    expect(screen.queryByTestId('status-sheet')).toBeNull();
  });

  it('picking a station or pressing locate closes the Status sheet', async () => {
    await renderApp();
    await act0(() => fireEvent.click(screen.getByText('status')));
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    expect(screen.queryByTestId('status-sheet')).toBeNull();
    await act0(() => fireEvent.click(screen.getByText('status')));
    await act0(() => fireEvent.click(screen.getByText('locate')));
    expect(screen.queryByTestId('status-sheet')).toBeNull();
  });
});

describe('the Renfe quick buttons in the top bar', () => {
  it('Nord opens its board already expanded', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="València-Estació del Nord"]')));
    expect((await screen.findByTestId('renfe-board')).dataset.expanded).toBe('true');
  });
});

describe('the switches', () => {
  it('?flightBoard=0 removes the quick button and ?mode=flights does not open the board', async () => {
    open('?flightBoard=0&mode=flights');
    await renderApp();
    expect(board()).toBeNull();
    expect(document.querySelector('.quick-access button[aria-label="Airport flights"]')).toBeNull();
    await act0(() => h.map.onSelectStation(AEROPORT, {}, undefined));
    expect(screen.queryByText('panel-flights')).toBeNull();
  });

  it('?mode=flights leaves the address, and the other parameters stay, when the board is turned off by the link or earlier', async () => {
    open('?flightBoard=0&mode=flights&lang=ca');
    await renderApp();
    expect(window.location.search).toBe('?flightBoard=0&lang=ca');
    cleanup();
    open('?mode=flights&lang=ca'); // the earlier ?flightBoard=0 is remembered on the device
    localStorage.setItem('xarxa_flight_board', '0');
    resetFlightBoardSwitch();
    await renderApp();
    expect(board()).toBeNull();
    expect(window.location.search).toBe('?lang=ca');
  });

  it("the server's off switch hides the quick button", async () => {
    const button = () => document.querySelector('.quick-access button[aria-label="Airport flights"]');
    await renderApp();
    expect(button()).not.toBeNull();
    await act0(() => setFlightBoardOff(true));
    expect(button()).toBeNull();
  });
});

// A sheet opened from a board (ADR-0037) goes wherever the top bar's one does.
describe('a board status sheet makes way', () => {
  let asked;
  const Probe = () => { asked = useBoardStatusOpen(); return null; };
  const ask = () => act0(() => openBoardStatus({ id: 'b', opener: document.body, network: 'airport', board: {} }));
  const width = window.innerWidth;
  afterEach(() => { window.innerWidth = width; });

  it.each([
    ['the airport marker of the map', () => h.map.onOpenFlights()],
    ['the menu of a phone', () => fireEvent.click(screen.getByText('toggle-sidebar'))],
    ['locate', () => fireEvent.click(screen.getByText('locate'))],
  ])('for %s', async (_, press) => {
    window.innerWidth = 500;
    render(<Probe />);
    await renderApp();
    await ask();
    expect(asked).toBe(true);
    await act0(press);
    expect(asked).toBe(false);
  });
});
