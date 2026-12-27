// @vitest-environment jsdom
// The map chunk cannot load (#311): the map area says so with Try again, and the rest of the app stays up. A file of its own, because the chunk is fetched once per page.
import React from 'react';
import { render, screen, act, cleanup } from '@testing-library/react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async () => ({ remove() {} })), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./utils/platform', async (orig) => ({ ...(await orig()), isAndroid: () => true }));
vi.mock('./components/MapView', () => { throw new TypeError('Failed to fetch dynamically imported module'); });
vi.mock('./components/StationPanel', async (orig) => ({ ...(await orig()), default: () => null }));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div data-testid="sidebar">
      <button onClick={p.onToggleSidebar}>toggle-sidebar</button>
      {p.onOpenFlights && <button onClick={p.onOpenFlights}>menu-flights</button>}
    </div>
  ),
}));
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
vi.mock('./utils/chunkReload', () => ({ isChunkLoadError: (e) => /dynamically imported/.test(e?.cause?.message || e?.message || ''), reloadOnceForNewBuild: () => false, setupChunkErrorRecovery() {} }));

import App from './App';
import { resetFlightBoardSwitch } from './utils/flightBoardSwitch';
import { setFlightBoardOff } from './services/flightBoardOff';

const act0 = (fn) => act(async () => { await fn(); });
const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetFlightBoardSwitch(); };
const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('xarxa_reports', '0'); // answered before: the first-start card (#406) stays out of the way
  open('');
  act(() => setFlightBoardOff(false));
});
afterEach(cleanup);

it('says the map could not load, with the sidebar still there', async () => {
  await renderApp();
  await act0(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(screen.getByText('The map could not load. Check your connection and try again.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.getByTestId('sidebar')).toBeTruthy();
});
