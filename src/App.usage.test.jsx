// @vitest-environment jsdom
// Usage events at App level (#323, ADR-0029): one event for the tap that opens a thing, none for an automatic open.
// MapView and the sheets are stubs; App's own wiring and the call to reportUsage are the real thing.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, board: null, auto: null, inspector: null, renfe: null, usage: null, visit: null }));

vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove() {} })), exitApp: vi.fn(), minimizeApp: vi.fn() } }));
vi.mock('./data/emtData', async (orig) => ({ ...(await orig()), getRealBusLines: () => [{ id: '1', name: 'Línea 1' }] }));
vi.mock('./components/MapView', () => ({ default: (p) => { h.map = p; return <div data-testid="map" />; } }));
vi.mock('./components/StationPanel', () => ({ default: (p) => { h.sheet = p; return <div data-testid="station-sheet" />; } }));
vi.mock('./components/RenfeStationBoard', () => ({ default: (p) => { h.renfe = p; return <div data-testid="renfe-board" />; } }));
vi.mock('./components/RenfeTrainPanel', () => ({ RenfeTrainPanel: () => null, default: () => null }));
vi.mock('./components/BusStopBoard', () => ({ default: (p) => { h.board = p; return <div data-testid="stop-sheet" />; } }));
vi.mock('./components/BusLineInspector', () => ({ default: (p) => { h.inspector = p; return <div data-testid="line-sheet" />; } }));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div>
      <button onClick={p.onOpenDashboard}>open-dashboard</button>
    </div>
  ),
}));
vi.mock('./components/FlightBoard', () => ({ default: () => <div data-testid="board" /> }));
vi.mock('./components/DashboardBoard', () => ({ default: () => <div data-testid="dashboard" /> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; return { start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }; } }));
vi.mock('./services/liveTracking', () => ({
  IDLE_STOP_AFTER_MS: 600000,
  createLiveTracker: () => ({ start() {}, stop() {}, setForeground() {} }),
  createLiveFixChannel: () => ({ publish() {}, get: () => null, subscribe: () => () => {} }),
}));
vi.mock('./services/userLocation', () => ({ locate: () => new Promise(() => {}), findNearestStation: () => null, NEAREST_STATION_RANGE_M: 450 }));
vi.mock('./services/arrivalStore', () => ({ default: { subscribe: () => () => {}, isApiRefused: () => false } }));
vi.mock('./services/trainPositionEngine', () => ({ default: { getLiveVehiclesFromMemory: () => [] } }));
vi.mock('./services/regionCheck', () => ({ startRegionCheck() {} }));
vi.mock('./services/apiTroubleWatch', () => ({ watchApiTrouble: () => () => {} }));
vi.mock('./services/useNetworkNotice', () => ({ useNetworkNotice: () => null }));
vi.mock('./utils/telemetry', () => ({
  setupIncidentReporting() {}, reportStationAccess() {}, reportApiTrouble() {},
  reportNormalUserVisit: (...a) => h.visit(...a),
  reportUsage: (...a) => h.usage(...a),
  usageStopName: (s) => (s?.network === 'metrobus' ? `MetroBus · ${s.name}` : s?.name ?? null),
  usageLineName: (l) => (l?.id ? `${l.network === 'metrobus' ? 'MetroBus' : 'EMT'} ${l.id}` : null),
}));
vi.mock('./utils/chunkReload', () => ({ isChunkLoadError: () => false, reloadOnceForNewBuild: () => false, setupChunkErrorRecovery() {} }));

import App from './App';
import { resetFlightBoardSwitch } from './utils/flightBoardSwitch';
import { buildAddressPing } from './utils/centrePin';

const STOP = { id: '1', name: 'Colón', coordinates: [-0.37, 39.47] };
const RENFE = { id: 'renfe:65000', name: 'Valencia-Nord', lines: ['C1'], coordinates: [-0.37, 39.46] };
const STATION = { properties: { name: 'Benimaclet', lines: [] }, geometry: { type: 'Point', coordinates: [-0.36, 39.48] } };
const act0 = (fn) => act(async () => { await fn(); });
const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };
const calls = () => h.usage.mock.calls.map(([type, f]) => [type, f.feature, f.name ?? null]);
const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetFlightBoardSwitch(); };

beforeEach(() => {
  Object.keys(h).forEach((k) => { h[k] = null; });
  h.usage = vi.fn();
  h.visit = vi.fn();
  localStorage.clear();
  open('');
});
afterEach(cleanup);

describe('feature opens from a tap', () => {
  it('a bus stop: from a hub, from the map and from the line inspector, one event each tap', async () => {
    await renderApp();
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.36, 39.48], accuracy: 10, nearestStation: STATION, distance: 100 }, 1));
    await act0(() => h.sheet.onSelectFeederStop({ ...STOP, name: 'MB', network: 'metrobus' })); // from the hub's list
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onSelectLine('1')); // opens the line inspector
    await act0(() => h.inspector.onSelectStop({ ...STOP, name: 'Xàtiva' }));
    expect(calls().filter((c) => c[1] === 'bus_stop').map((c) => c[2])).toEqual(['MetroBus · MB', 'Colón', 'Xàtiva']);
  });

  it('closing a stop (null) sends nothing', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(null));
    expect(h.usage).not.toHaveBeenCalled();
  });

  it('a bus line, named with its network, from a stop board', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    h.usage.mockClear();
    await act0(() => h.board.onSelectLine('1'));
    expect(calls()).toEqual([['feature_open', 'bus_line', 'EMT 1']]);
  });

  it('a Renfe Station, from the map and from a hub, and a Renfe Train with its line', async () => {
    await renderApp();
    await act0(() => h.map.onSelectRenfeStation(RENFE));
    await act0(() => h.map.onSelectRenfeTrain({ tripId: 't1', line: 'C2' }));
    expect(calls()).toEqual([['feature_open', 'renfe_station', 'Valencia-Nord'], ['feature_open', 'renfe_train', 'C2']]);
    await act0(() => h.map.onSelectRenfeStation(null));
    await act0(() => h.map.onSelectRenfeTrain(null));
    expect(h.usage).toHaveBeenCalledTimes(2);
  });

  it('the locate button, once per press, and not the launch-time locate', async () => {
    await renderApp();
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.36, 39.48], accuracy: 10, nearestStation: STATION, distance: 100 }, 1));
    expect(h.usage).not.toHaveBeenCalled();
    await act0(() => fireEvent.click(screen.getByText('locate')));
    expect(calls()).toEqual([['feature_open', 'locate', null]]);
  });

  it('the dashboard, from the menu', async () => {
    await renderApp();
    await act0(() => fireEvent.click(screen.getByText('open-dashboard')));
    expect(calls()).toEqual([['feature_open', 'dashboard', null]]);
  });

  it('the Flight Board, from a button, once however it is opened again', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    expect(calls()).toEqual([['feature_open', 'flight_board', null]]);
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]'))); // already open: nothing new
    expect(h.usage).toHaveBeenCalledTimes(1);
  });
});

describe('automatic opens send nothing', () => {
  it('a page restored with the Flight Board or the dashboard open', async () => {
    open('?mode=flights');
    await renderApp();
    expect(screen.getByTestId('board')).toBeTruthy();
    cleanup();
    open('?mode=dashboard');
    await renderApp();
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    expect(h.usage).not.toHaveBeenCalled();
  });

  it('Back and forward between the board and the map', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
    h.usage.mockClear();
    await act0(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 20)); });
    await act0(async () => { window.history.forward(); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByTestId('board')).not.toBeNull();
    expect(h.usage).not.toHaveBeenCalled();
  });

  it('a launch-time fix that opens the hub', async () => {
    await renderApp();
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.36, 39.48], accuracy: 10, nearestStation: STATION, distance: 100 }, 1));
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(h.usage).not.toHaveBeenCalled();
  });

  it('a re-render of an open sheet', async () => {
    await renderApp();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.36, 39.48], accuracy: 10, nearestStation: STATION, distance: 100 }, 1));
    await act0(() => fireEvent.click(screen.getByText('open-dashboard')));
    expect(calls().filter((c) => c[1] === 'bus_stop')).toHaveLength(1);
  });
});

describe('the visit', () => {
  it('is offered again when the app becomes visible; telemetry decides whether a new Session has started', async () => {
    await renderApp();
    expect(h.visit).not.toHaveBeenCalled();
    await act0(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(h.visit).toHaveBeenCalledTimes(1);
  });

  it('never holds the street name of an address pin (ADR-0029)', async () => {
    await renderApp();
    const { station, userLocation } = buildAddressPing({ name: 'Carrer de Colón 12, València', coordinates: [-0.37, 39.47] }, Date.now());
    await act0(() => h.map.onSelectStation(station, { userLocation }));
    await act0(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(h.visit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(h.visit.mock.calls)).not.toContain('Colón');
  });
});
