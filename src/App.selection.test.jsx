// @vitest-environment jsdom
// App-level selection rules (#189): one sheet at a time, the trip is never ended unasked, Back = the X.
// MapView, the sheets and the heavy services are stubs; App's own state and wiring are the real thing.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, board: null, auto: null, back: null, locate: null, renfe: null, line: null, card: null }));

vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async (_, fn) => { h.back = fn; return { remove() {} }; }), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./data/emtData', async (orig) => ({ ...(await orig()), getRealBusLines: () => [{ id: '1', name: 'Line 1' }] }));
vi.mock('./utils/platform', async (orig) => ({ ...(await orig()), isAndroid: () => true }));
vi.mock('./components/MapView', () => ({ default: (p) => { h.map = p; return <div data-testid="map" data-pin={p.userLocation ? 'yes' : 'no'} />; } }));
vi.mock('./components/StationPanel', () => ({
  default: (p) => { h.sheet = p; return <div data-testid="station-sheet"><button onClick={p.onClose}>x-station</button></div>; },
}));
// The board loads lazily, so without this the real one may or may not arrive during a test (it needs more of StationPanel than the mock above has).
vi.mock('./components/RenfeStationBoard', () => ({ default: function Board(p) { h.renfe = p; const [mount] = React.useState(() => { h.mounts = (h.mounts ?? 0) + 1; return h.mounts; }); return <div data-testid="renfe-sheet" data-mount={mount}><button onClick={p.onClose}>x-renfe</button></div>; } }));
vi.mock('./data/metrobusLineView', () => ({ getMetrobusLineView: () => new Promise((r) => { h.line = r; }) }));
vi.mock('./components/BusStopBoard', () => ({
  default: (p) => { h.board = p; return <div data-testid="stop-sheet"><button onClick={p.onClose}>x-stop</button></div>; },
}));
vi.mock('./components/BusLineInspector', () => ({ default: (p) => { h.card = p; return <button data-testid="line-sheet" onClick={p.onClose}>x-line</button>; } }));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div data-testid="sidebar" data-open={String(p.isOpen)}>
      <button onClick={p.onToggleSidebar}>toggle-sidebar</button>
      <button onClick={p.onOpenDashboard}>open-dashboard</button>
    </div>
  ),
}));
vi.mock('./components/DashboardBoard', () => ({ default: (p) => <button data-testid="dashboard" onClick={p.onExit}>exit-dashboard</button> }));
vi.mock('./components/SearchBar', () => ({ default: (p) => { h.search = p; return null; } }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; return { start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }; } }));
vi.mock('./services/liveTracking', () => ({
  createLiveTracker: () => ({ start() {}, stop() {}, setForeground() {} }),
  createLiveFixChannel: () => ({ publish() {}, get: () => null, subscribe: () => () => {} }),
}));
vi.mock('./services/userLocation', () => ({
  locate: (o) => new Promise((resolve) => { h.locate = { o, resolve }; }),
  findNearestStation: () => null,
  NEAREST_STATION_RANGE_M: 450,
}));
vi.mock('./services/arrivalStore', () => ({ default: { subscribe: () => () => {}, isApiRefused: () => false } }));
vi.mock('./services/trainPositionEngine', () => ({ default: { getLiveVehiclesFromMemory: () => [] } }));
vi.mock('./services/regionCheck', () => ({ startRegionCheck() {} }));
vi.mock('./services/apiTroubleWatch', () => ({ watchApiTrouble: () => () => {} }));
vi.mock('./services/useNetworkNotice', () => ({ useNetworkNotice: () => null }));
vi.mock('./utils/telemetry', () => ({
  setupIncidentReporting() {}, reportNormalUserVisit() {}, reportStationAccess() {}, reportApiTrouble() {}, reportUsage() {}, usageStopName: (s) => s?.name ?? null, usageLineName: (l) => l?.id ?? null,
}));
vi.mock('./utils/chunkReload', () => ({ isChunkLoadError: () => false, reloadOnceForNewBuild: () => false, setupChunkErrorRecovery() {} }));

import App from './App';

const STATION = { properties: { name: 'Benimaclet', lines: [] }, geometry: { type: 'Point', coordinates: [-0.36, 39.48] } };
const STOP = { id: '1', name: 'Stop', coordinates: [-0.37, 39.47] };
const fix = (n = 1) => ({ status: 'located', coordinates: [-0.36 + n * 1e-5, 39.48], accuracy: 10, nearestStation: STATION, distance: 100 });
const act0 = (fn) => act(async () => { await fn(); });
const sheets = () => ({
  station: Boolean(screen.queryByTestId('station-sheet')),
  stop: Boolean(screen.queryByTestId('stop-sheet')),
  line: Boolean(screen.queryByTestId('line-sheet')),
});
const startTrip = () => act0(() => h.sheet.onJourneyOverlayChange({ onTrip: true, view: 'trip' }));
const back = () => act0(() => h.back());

beforeEach(() => {
  Object.keys(h).forEach((k) => { h[k] = null; });
  window.history.replaceState({}, '', '/');
});
afterEach(cleanup);

const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };

describe('auto-locate (N1)', () => {
  it('opens the hub on an empty map', async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(), 1));
    expect(sheets()).toEqual({ station: true, stop: false, line: false });
  });
  it('does nothing over a bus stop, so no second sheet', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.auto.onFix(fix(), 1));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
  });
  it('does nothing during a bus-stop trip and leaves the trip guard on', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onJourneyOverlayChange({ onTrip: true, view: 'trip' }));
    await act0(() => h.auto.onFix(fix(), 2));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
  });
  it('refines the hub it opened, and does not reopen it once closed', async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(1), 1));
    const first = h.sheet.station;
    await act0(() => h.auto.onFix(fix(2), 1));
    expect(h.sheet.station).not.toBe(first);
    expect(sheets().station).toBe(true);
    fireEvent.click(screen.getByText('x-station'));
    await act0(() => h.auto.onFix(fix(3), 1));
    expect(sheets().station).toBe(false);
  });
});

describe('Android Back is the X (N2, N8)', () => {
  it('Back on a GPS hub removes the pin and sheet like its X', async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(), 1));
    expect(screen.getByTestId('map').dataset.pin).toBe('yes');
    await back();
    expect(sheets().station).toBe(false);
    expect(screen.getByTestId('map').dataset.pin).toBe('no');
  });
  it('Back on a stop opened from the hub returns to the hub', async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(), 1));
    await act0(() => h.sheet.onSelectFeederStop(STOP));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
    await back();
    expect(sheets()).toEqual({ station: true, stop: false, line: false });
  });
  it('Back closes the line inspector instead of leaving', async () => {
    const { App: CapApp } = await import('@capacitor/app');
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('1'));
    expect(sheets().line).toBe(true);
    await back(); // the card opened last, so it closes first (#486)
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
    await back();
    expect(sheets().stop).toBe(false);
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
    await back(); // nothing left to close: the app goes to the background, it does not end
    expect(CapApp.minimizeApp).toHaveBeenCalledTimes(1);
    expect(CapApp.exitApp).not.toHaveBeenCalled();
  });
});

describe('Back with a bus stop and a line card: the one opened last closes first (#486)', () => {
  const PIN = { isPin: true, properties: { name: 'Map Ping', lines: [], isPin: true }, geometry: { type: 'Point', coordinates: [-0.37, 39.47] } };
  const PIN_AT = { isMapClick: true, status: 'located', coordinates: [-0.37, 39.47] };
  const STOP_B = { id: '2', name: 'Stop B', coordinates: [-0.371, 39.471] };
  const open = (station = false, stop = false, line = false) => ({ station, stop, line });
  const pinStopLine = async () => {
    const { App: CapApp } = await import('@capacitor/app');
    CapApp.minimizeApp.mockClear();
    await renderApp();
    await act0(() => h.map.onSelectStation(PIN, { userLocation: PIN_AT }));
    await act0(() => h.sheet.onSelectFeederStop(STOP));
    await act0(() => h.board.onSelectLine('1'));
    expect(sheets()).toEqual(open(false, true, true));
    return CapApp;
  };

  it('pin sheet, stop, line: Back gives stop, pin sheet, map, then the background', async () => {
    const CapApp = await pinStopLine();
    await back();
    expect(sheets()).toEqual(open(false, true));
    await back();
    expect(sheets()).toEqual(open(true));
    expect(h.map.centrePinActive).toBe(true); // centre mode and the pin outlived the line card
    expect(screen.getByTestId('map').dataset.pin).toBe('yes');
    await back();
    expect(sheets()).toEqual(open());
    expect(screen.getByTestId('map').dataset.pin).toBe('no');
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
    await back();
    expect(CapApp.minimizeApp).toHaveBeenCalledTimes(1);
  });

  it('line, stop from its list: Back gives line, then map', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('1'));
    await act0(() => h.card.onSelectStop(STOP_B));
    expect(sheets()).toEqual(open(false, true, true));
    await back();
    expect(sheets()).toEqual(open(false, false, true));
    await back();
    expect(sheets()).toEqual(open());
  });

  it('pin sheet, stop, line, another stop from the list: Back closes that stop, then the line, then the map', async () => {
    await pinStopLine();
    await act0(() => h.card.onSelectStop(STOP_B));
    await back();
    expect(sheets()).toEqual(open(false, false, true));
    await back();
    expect(sheets()).toEqual(open()); // the new stop had no sheet to return to
  });

  it('the X on the stop, with the card open, brings the pin sheet back under it', async () => {
    await pinStopLine();
    await act0(() => fireEvent.click(screen.getByText('x-stop')));
    expect(sheets()).toEqual(open(true, false, true));
    await back(); // #189: the card before the station sheet
    expect(sheets()).toEqual(open(true));
  });

  it('the X on the card closes only the card; the stop still returns to the pin sheet', async () => {
    await pinStopLine();
    await act0(() => fireEvent.click(screen.getByText('x-line')));
    expect(sheets()).toEqual(open(false, true));
    await act0(() => fireEvent.click(screen.getByText('x-stop')));
    expect(sheets()).toEqual(open(true));
  });

  it('a MetroBus line, which opens later than the tap, closes before the stop, then the pin sheet returns', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(PIN, { userLocation: PIN_AT }));
    await act0(() => h.sheet.onSelectFeederStop(STOP));
    await act0(() => h.board.onSelectLine('L1', 'metrobus'));
    expect(sheets().line).toBe(false);
    await act0(() => h.line({ id: 'L1', network: 'metrobus' }));
    expect(sheets()).toEqual(open(false, true, true));
    await back();
    expect(sheets()).toEqual(open(false, true));
    await back();
    expect(sheets()).toEqual(open(true));
  });
});

describe('locate press (N3, N4, N5)', () => {
  it('opens the hub and closes the bus stop', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    expect(sheets()).toEqual({ station: true, stop: false, line: false });
  });
  it('refines the hub it opened (the final fix replaces the interim hub)', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    const interim = h.sheet.station;
    await act0(() => h.locate.resolve(fix(2)));
    expect(h.sheet.station).not.toBe(interim);
    expect(h.sheet.station.geometry.coordinates).toEqual(fix(2).coordinates);
  });
  it('a stop picked after the press is never replaced by a later fix', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
  });
  it('a stop picked before the first fix is not replaced by it either', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
  });
  it('a hub closed during refinement stays closed', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    fireEvent.click(screen.getByText('x-station'));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets().station).toBe(false);
  });
  it('a late fix does not touch the selection on a trip', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    const hub = h.sheet.station;
    await startTrip();
    await act0(() => h.locate.resolve(fix(2)));
    expect(h.sheet.station).toBe(hub);
  });
});

describe('trip guard on the sidebar and the dashboard (N6)', () => {
  const onTripHub = async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(), 1));
    await startTrip();
  };
  it('opening the sidebar on a trip asks first; Keep leaves everything', async () => {
    await onTripHub();
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
    expect(sheets().station).toBe(true);
    fireEvent.click(screen.getByText(/keep/i));
    expect(sheets().station).toBe(true);
    expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
  });
  it('End opens the sidebar and drops the sheet', async () => {
    await onTripHub();
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    fireEvent.click(screen.getByText(/end/i, { selector: 'button' }));
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
    expect(sheets().station).toBe(false);
  });
  it('closing the sidebar never asks', async () => {
    await renderApp();
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
  });
  it('entering the dashboard on a trip asks first', async () => {
    await onTripHub();
    fireEvent.click(screen.getByText('open-dashboard'));
    expect(screen.queryByTestId('dashboard')).toBeNull();
    fireEvent.click(screen.getByText(/keep/i));
    expect(sheets().station).toBe(true);
    fireEvent.click(screen.getByText('open-dashboard'));
    fireEvent.click(screen.getByText(/end/i, { selector: 'button' }));
    expect(screen.getByTestId('dashboard')).toBeTruthy();
  });
  it('opening the dashboard off a trip goes straight in', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('open-dashboard'));
    expect(screen.getByTestId('dashboard')).toBeTruthy();
  });
});

describe('popstate (N7)', () => {
  it('a popstate event does not throw', async () => {
    await renderApp();
    const errors = [];
    const onError = (e) => errors.push(e.error);
    window.addEventListener('error', onError);
    await act0(() => window.dispatchEvent(new PopStateEvent('popstate')));
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
  });
});

const PIN = { properties: { name: 'Map Ping', isPin: true, lines: [] }, isPin: true, geometry: { type: 'Point', coordinates: [-0.35, 39.47] } };
const pinLoc = (extra = {}) => ({ status: 'located', isMapClick: true, coordinates: [-0.35, 39.47], fetchedAt: 1, ...extra });
const pin = () => screen.getByTestId('map').dataset.pin;

describe('locate press that lost its place (review 2)', () => {
  it('a fix after a pick changes nothing the viewer owns: no dot', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
    expect(pin()).toBe('no');
    expect(h.map.following).toBeFalsy();
    expect(screen.queryByText('locate')).toBeTruthy();
  });
  it('a hub closed before the refinement gets no dot back', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    fireEvent.click(screen.getByText('x-station'));
    await act0(() => h.locate.resolve(fix(2)));
    expect(pin()).toBe('no');
  });
  it('a failure does not remove a pin placed after the press', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc() }));
    await act0(() => h.locate.resolve({ status: 'timeout' }));
    expect(pin()).toBe('yes');
    expect(sheets().station).toBe(true);
  });
  it('a centre pin dragged after the press is not replaced by the fix', async () => {
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc({ centrePin: true }), centrePin: true }));
    const dragged = h.sheet.station;
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    await act0(() => h.locate.resolve(fix(2)));
    expect(h.sheet.station).toBe(dragged);
    expect(h.map.userLocation.isMapClick).toBe(true);
  });
  it('a Journey open at the press keeps its sheet; one opened after the press ignores the fix', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onJourneyOpenChange(true));
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix(fix(1)));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
    cleanup();
    await renderApp();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onJourneyOpenChange(true));
    await act0(() => h.locate.resolve(fix(2)));
    expect(sheets()).toEqual({ station: false, stop: true, line: false });
    expect(pin()).toBe('no');
  });
});

describe('launch fix claim across the dashboard (review 3)', () => {
  it('launch fix, sidebar closes the hub, dashboard, exit, fix: the hub opens', async () => {
    await renderApp();
    await act0(() => h.auto.onFix(fix(1), 1));
    expect(sheets().station).toBe(true);
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    expect(sheets().station).toBe(false);
    fireEvent.click(screen.getByText('open-dashboard'));
    fireEvent.click(screen.getByText('exit-dashboard'));
    await act0(async () => {});
    await act0(() => h.auto.onFix(fix(2), 1));
    expect(sheets().station).toBe(true);
  });
});

describe('End your trip? clears the pin (review 6)', () => {
  it('ending a trip for the dashboard removes a map pin', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc() }));
    await startTrip();
    fireEvent.click(screen.getByText('open-dashboard'));
    fireEvent.click(screen.getByText(/end/i, { selector: 'button' }));
    fireEvent.click(screen.getByText('exit-dashboard'));
    await act0(async () => {});
    expect(pin()).toBe('no');
  });
});

describe('Renfe Station selection (#215)', () => {
  const RENFE = { id: 'renfe:65000', name: 'Valencia-Nord', lines: ['C1'], coordinates: [-0.37, 39.46] };
  const ringed = () => h.map.selectedRenfeStation?.id ?? null;

  it('a station picked from the search has its place, so the map centres it and its board offers Nav (#384)', async () => {
    render(<App />);
    await act0(() => fireEvent.click(document.querySelector('.search-toggle-btn') ?? document.querySelector('.search-field')));
    await act0(() => h.search.onSelectRenfeStation({ id: 'renfe:65000', name: 'Valencia-Nord', lines: ['C1'], lat: 39.46, lon: -0.37 }));
    expect(h.map.selectedRenfeStation.coordinates).toEqual([-0.37, 39.46]);
    expect(h.renfe.station.coordinates).toEqual([-0.37, 39.46]);
  });
  it('selecting it closes the other sheets', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.map.onSelectRenfeStation(RENFE));
    expect(ringed()).toBe(RENFE.id);
    expect(sheets()).toEqual({ station: false, stop: false, line: false });
  });
  it('a Metro station, a bus stop or a map ping clears the ring', async () => {
    await renderApp();
    for (const pick of [
      () => h.map.onSelectStation(STATION),
      () => h.map.onSelectBusStop(STOP),
      () => h.map.onSelectStation({ properties: { name: 'Map Ping', isPin: true, lines: [] }, isPin: true, geometry: STATION.geometry }, { userLocation: { coordinates: [-0.36, 39.48], isMapClick: true, status: 'located' } }),
    ]) {
      await act0(() => h.map.onSelectRenfeStation(RENFE));
      expect(ringed()).toBe(RENFE.id);
      await act0(pick);
      expect(ringed()).toBe(null);
      await act0(() => h.map.onSelectBusStop(null));
    }
  });
  it('a launch/resume auto-locate fix leaves the open board alone, like a bus stop board (#216)', async () => {
    await renderApp();
    await act0(() => h.map.onSelectRenfeStation(RENFE));
    await act0(() => h.auto.onFix(fix(), 1));
    expect(ringed()).toBe(RENFE.id);
  });
  it('clearing it from the map leaves the ring off', async () => {
    await renderApp();
    await act0(() => h.map.onSelectRenfeStation(RENFE));
    await act0(() => h.map.onSelectRenfeStation(null));
    expect(ringed()).toBe(null);
  });
});

describe('a trip in a Renfe board, and a late MetroBus line (#333)', () => {
  const RENFE = { id: 'renfe:65000', name: 'Valencia-Nord', lines: ['C1'], coordinates: [-0.37, 39.46] };
  const renfeOpen = () => Boolean(screen.queryByTestId('renfe-sheet'));
  const renfeTrip = async () => {
    await renderApp();
    await act0(() => h.map.onSelectRenfeStation(RENFE));
    await act0(() => h.renfe.onJourneyOverlayChange({ onTrip: true, view: 'trip' }));
  };
  it('Back asks before it ends a trip that runs in the Renfe board', async () => {
    await renfeTrip();
    await back();
    expect(renfeOpen()).toBe(true);
    expect(screen.getByText(/keep/i)).toBeTruthy();
  });
  it('End your trip? from the sidebar ends a trip in the Renfe board', async () => {
    await renfeTrip();
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    fireEvent.click(screen.getByText(/end/i, { selector: 'button' }));
    expect(renfeOpen()).toBe(false);
  });
  it('the X of a Renfe board opened from a pin returns to the pin sheet', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc() }));
    await act0(() => h.sheet.onSelectRenfeStation(RENFE));
    fireEvent.click(screen.getByText('x-renfe'));
    expect(sheets().station).toBe(true);
  });
  it('Back on a Renfe board opened from a pin does the same as the X', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc() }));
    await act0(() => h.sheet.onSelectRenfeStation(RENFE));
    await back();
    expect({ sheet: sheets().station, pin: screen.getByTestId('map').dataset.pin }).toEqual({ sheet: true, pin: 'yes' });
  });
  it('a MetroBus line that loads late does not close a station picked meanwhile', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('161', 'metrobus'));
    await act0(() => h.map.onSelectStation(STATION));
    await act0(() => h.line({ id: '161', network: 'metrobus', routes: [], stops: [] }));
    expect(sheets()).toEqual({ station: true, stop: false, line: false });
  });
  it('a MetroBus line that loads late does not end a trip started meanwhile', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(STATION));
    fireEvent.click(screen.getByTitle(/search/i));
    await act0(() => h.search.onSelectBusLine({ id: '161', network: 'metrobus' }));
    await startTrip(); // starting a trip is not a pick
    await act0(() => h.line({ id: '161', network: 'metrobus', routes: [], stops: [] }));
    expect(sheets().station).toBe(true);
  });
  it('a station picked over the line inspector closes the inspector', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('1'));
    await act0(() => h.map.onSelectStation(STATION));
    expect(sheets()).toEqual({ station: true, stop: false, line: false });
  });
  it('a pin over the line inspector keeps the inspector', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('1'));
    await act0(() => h.map.onSelectStation(PIN, { userLocation: pinLoc() }));
    expect(sheets().line).toBe(true);
  });
  it('Back on End your trip? from a pick keeps the trip and drops the pick', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(STATION));
    await startTrip();
    await act0(() => fireEvent.click(screen.getByText('open-dashboard')));
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    await back();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sheets().station).toBe(true); // the trip goes on
    expect(screen.queryByTestId('dashboard')).toBeNull(); // the pick is dropped
  });
  it('Back on End your trip? from a Back that would close the station keeps the trip', async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation(STATION));
    await startTrip();
    await back();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    await back();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sheets().station).toBe(true);
  });
  it('End your trip? ends the trip when the pick is the station it runs in', async () => {
    await renderApp();
    const nord = () => screen.getByRole('button', { name: /nord/i });
    fireEvent.click(nord());
    await act0(async () => {});
    const mount = () => screen.getByTestId('renfe-sheet').dataset.mount;
    const before = mount();
    await act0(() => h.renfe.onJourneyOverlayChange({ onTrip: true, view: 'trip' }));
    fireEvent.click(nord());
    fireEvent.click(screen.getByText(/end/i, { selector: 'button' }));
    expect(mount()).not.toBe(before); // a new board: the trip lives in the old one
  });
});

describe('focus after the search closes (#386)', () => {
  const width = window.innerWidth;
  afterEach(() => { window.innerWidth = width; });
  const openSearch = () => act0(() => fireEvent.click(document.querySelector('.ss-search')));

  it('goes back to the search button on a wide window, and stays away on a phone', async () => {
    window.innerWidth = 1440;
    render(<App />);
    await openSearch();
    await act0(() => fireEvent.click(document.querySelector('.search-backdrop')));
    expect(document.activeElement).toBe(document.querySelector('.ss-search'));
    document.activeElement.blur();
    window.innerWidth = 768;
    await openSearch();
    await act0(() => fireEvent.click(document.querySelector('.search-backdrop')));
    expect(document.activeElement).toBe(document.body);
  });

  it('stays on "End your trip?" when the chosen result asks it', async () => {
    window.innerWidth = 1440;
    render(<App />);
    await act0(() => h.map.onSelectStation(STATION));
    await startTrip();
    await openSearch();
    await act0(() => { h.search.onSelectStation({ ...STATION, properties: { ...STATION.properties, name: 'Colón' } }); h.search.onClose(); });
    expect(screen.getByRole('alertdialog').contains(document.activeElement)).toBe(true);
  });
});

it('the menu starts closed on a wide desktop window too (#388)', () => {
  const [w, h0] = [window.innerWidth, window.innerHeight];
  window.innerWidth = 1920; window.innerHeight = 1080;
  render(<App />);
  expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
  window.innerWidth = w; window.innerHeight = h0;
});
