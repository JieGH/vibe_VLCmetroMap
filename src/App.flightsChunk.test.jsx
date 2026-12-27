// @vitest-environment jsdom
// A Flight Board chunk that cannot load (offline, #309): the app says so, stays up and lets it close. A file of its own, because the chunk is fetched once per page.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, back: null, loads: 0 }));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async (_, fn) => { h.back = fn; return { remove() {} }; }), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./utils/platform', async (orig) => ({ ...(await orig()), isAndroid: () => true }));
vi.mock('./components/MapView', () => {
  const MapStub = (p) => { Object.assign(h, { map: p }); return <div data-testid="map" />; };
  return { default: MapStub };
});
vi.mock('./components/StationPanel', async (orig) => ({ ...(await orig()), default: () => null }));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div data-testid="sidebar">
      <button onClick={p.onToggleSidebar}>toggle-sidebar</button>
    </div>
  ),
}));
vi.mock('./components/FlightBoard', () => { h.loads += 1; throw new TypeError('Failed to fetch dynamically imported module'); });
vi.mock('./components/DashboardBoard', () => ({ default: () => <div data-testid="dashboard" /> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: () => ({ start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }) }));
vi.mock('./services/liveTracking', () => ({
  createLiveTracker: () => ({ start() {}, stop() {}, setForeground() {} }),
  createLiveFixChannel: () => ({ publish() {}, subscribe: () => () => {} }),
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

const act0 = (fn) => act(async () => { await fn(); });
const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetFlightBoardSwitch(); };
const sheet = () => screen.queryByRole('complementary', { name: 'Valencia Airport flight board' });
const settle = () => act0(() => new Promise((r) => setTimeout(r, 320))); // the sheet's dismiss animation is 280 ms
const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };

beforeEach(() => {
  h.map = null; h.back = null; h.loads = 0;
  localStorage.clear();
  localStorage.setItem('xarxa_reports', '0'); // answered before: the first-start card (#406) stays out of the way
  open('');
  act(() => setFlightBoardOff(false));
});
afterEach(cleanup);

it('says it could not load and closes, with the app still up', async () => {
  await renderApp();
  await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
  await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(screen.getByText('The flight board could not load. Check your connection and try again.')).toBeTruthy();
  expect(screen.getByTestId('map')).toBeTruthy();
  expect(sheet()).not.toBeNull(); // the sheet is there, so it can be closed
  await act0(() => fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' })));
  await settle();
  expect(sheet()).toBeNull();
  expect(window.location.search).toBe('');
});

it('makes a fresh attempt when Forward comes back to ?mode=flights after a failure', async () => {
  await renderApp();
  await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
  await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
  const first = h.loads;
  await act0(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 20)); });
  expect(sheet()).toBeNull();
  await act0(async () => { window.history.forward(); await new Promise((r) => setTimeout(r, 20)); });
  expect(h.loads).toBeGreaterThan(first);
});

it('makes a fresh attempt when the button opens it again after a failure', async () => {
  await renderApp();
  await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
  await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
  const first = h.loads;
  await act0(() => fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' })));
  await settle();
  expect(sheet()).toBeNull();
  await act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')));
  await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(h.loads).toBeGreaterThan(first);
});
