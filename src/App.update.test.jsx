// @vitest-environment jsdom
// App-level rules of the update check: Android app only, and the prompt waits until the map is idle.
// MapView, the sheets and the heavy services are stubs; App, the hook, the service, the card and the gate are real.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, board: null, auto: null, back: null, locate: null, platform: 'android', sidebar: null, statusOn: false }));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => h.platform } }));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (name, fn) => { if (name === 'backButton') h.back = fn; return { remove() {} }; }),
    exitApp: vi.fn(), minimizeApp: vi.fn(),
    getInfo: vi.fn(async () => ({ version: '1.14.0' })),
  },
}));
vi.mock('./utils/serviceStatusSwitch', () => ({ serviceStatusOn: () => h.statusOn })); // off: the strip is not drawn
vi.mock('./data/emtData', async (orig) => ({ ...(await orig()), getRealBusLines: () => [{ id: '1', name: 'Line 1' }] }));
vi.mock('./components/MapView', () => ({ default: (p) => { h.map = p; return <div data-testid="map" data-pin={p.userLocation ? 'yes' : 'no'} />; } }));
vi.mock('./components/StationPanel', async (orig) => ({
  ...(await orig()), // the Flight Board's sheet takes its heights from here
  default: (p) => { h.sheet = p; return <div data-testid="station-sheet"><button onClick={p.onClose}>x-station</button></div>; },
}));
vi.mock('./components/BusStopBoard', () => ({
  default: (p) => { h.board = p; return <div data-testid="stop-sheet"><button onClick={p.onClose}>x-stop</button></div>; },
}));
vi.mock('./components/BusLineInspector', () => ({ default: (p) => <button data-testid="line-sheet" onClick={p.onClose}>x-line</button> }));
vi.mock('./components/Sidebar', () => ({
  default: (p) => (
    <div data-testid="sidebar" data-open={String(p.isOpen)}>
      <button onClick={p.onToggleSidebar}>toggle-sidebar</button>
      <span data-testid="row">{p.update ? p.update.status : 'no-row'}</span>
      <button onClick={p.onOpenDashboard}>open-dashboard</button>
      <button onClick={p.onOpenFeedback}>open-feedback</button>
    </div>
  ),
}));
vi.mock('./components/FlightBoard', () => ({ default: () => <div data-testid="flight-board" /> }));
vi.mock('./components/DashboardBoard', () => ({ default: (p) => <button data-testid="dashboard" onClick={p.onExit}>exit-dashboard</button> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; return { start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }; } }));
vi.mock('./services/liveTracking', () => ({
  createLiveTracker: () => ({ start() {}, stop() {}, setForeground() {} }),
  createLiveFixChannel: () => ({ publish() {}, subscribe: () => () => {} }),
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
import { App as CapApp } from '@capacitor/app';
import { resetSession } from './services/appUpdate';

const RELEASE = { tag_name: 'v1.15.0', draft: false, prerelease: false, assets: [{ name: 'Xarxa-capacitor.apk', state: 'uploaded' }] };
const STOP = { id: '1', name: 'Stop', coordinates: [-0.37, 39.47] };
const act0 = (fn) => act(async () => { await fn(); });
const back = () => act0(() => h.back());
const card = () => screen.queryByRole('dialog', { name: 'Update available' });
let fetchMock;

beforeEach(() => {
  Object.keys(h).forEach((k) => { if (k !== 'platform') h[k] = null; });
  h.platform = 'android';
  window.localStorage.clear();
  localStorage.setItem('xarxa_reports', '0'); // answered before: the first-start card (#406) stays out of the way
  resetSession();
  window.history.replaceState({}, '', '/');
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => RELEASE }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); CapApp.minimizeApp.mockClear(); CapApp.exitApp.mockClear(); });

const renderApp = async ({ ready = true } = {}) => {
  await act0(async () => { render(<App />); });
  await act0(async () => {});
  if (ready) await act0(() => h.map.onReady());
  await act0(async () => {});
};
const closeSidebar = async () => {
  if (screen.getByTestId('sidebar').dataset.open === 'true') fireEvent.click(screen.getByText('toggle-sidebar'));
  await act0(async () => {});
};
const updateCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('api.github.com'));

describe.each(['web', 'ios'])('on %s', (platform) => {
  it('makes no request, shows no row and no prompt', async () => {
    h.platform = platform;
    await renderApp();
    await closeSidebar();
    expect(updateCalls()).toHaveLength(0);
    expect(card()).toBeNull();
    expect(screen.getByTestId('row').textContent).toBe('no-row');
    expect(Object.keys(window.localStorage)).toEqual(['xarxa_reports']); // only the answer set in beforeEach
  });
});

describe('on Android', () => {
  it('checks once after launch and offers the update when the map is idle', async () => {
    await renderApp();
    await closeSidebar();
    expect(updateCalls()).toHaveLength(1);
    expect(card()).toBeTruthy();
    expect(screen.getByText('Version 1.15.0 is ready. You have 1.14.0.')).toBeTruthy();
    expect(screen.getByTestId('row').textContent).toBe('update');
  });
  it('waits for the map to be ready', async () => {
    await renderApp({ ready: false });
    await closeSidebar();
    expect(card()).toBeNull();
    await act0(() => h.map.onReady());
    expect(card()).toBeTruthy();
  });
  it('waits while the sidebar is open', async () => {
    await renderApp({ ready: false });
    if (screen.getByTestId('sidebar').dataset.open !== 'true') fireEvent.click(screen.getByText('toggle-sidebar'));
    await act0(() => h.map.onReady());
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
    expect(card()).toBeNull();
    await closeSidebar();
    expect(card()).toBeTruthy();
  });
  it('Back closes the service status sheet first, then the sidebar, and only then leaves the app', async () => {
    h.statusOn = true;
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) })); // no update card: it is above the panel
    await renderApp();
    if (screen.getByTestId('sidebar').dataset.open !== 'true') fireEvent.click(screen.getByText('toggle-sidebar'));
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /^Service status:/ }));
    expect(screen.getByRole('complementary', { name: 'Service status' })).toBeTruthy();
    await back();
    expect(screen.queryByRole('complementary', { name: 'Service status' })).toBeNull();
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
    await back();
    expect(screen.getByTestId('sidebar').dataset.open).toBe('false');
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
  });
  it('waits while the service status sheet is open and shows once it is closed', async () => {
    h.statusOn = true;
    await renderApp({ ready: false });
    await closeSidebar();
    fireEvent.click(screen.getByRole('button', { name: /^Service status:/ }));
    await act0(() => h.map.onReady());
    expect(card()).toBeNull();
    await back();
    expect(card()).toBeTruthy();
  });
  it('the search button gives way in one tap: it closes the service status sheet and opens the search', async () => {
    h.statusOn = true;
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await renderApp();
    await closeSidebar();
    fireEvent.click(screen.getByRole('button', { name: /^Service status:/ }));
    expect(screen.getByRole('complementary', { name: 'Service status' })).toBeTruthy();
    fireEvent.click(document.querySelector('.ss-search'));
    expect(screen.queryByRole('complementary', { name: 'Service status' })).toBeNull();
    expect(document.querySelector('.ss-search').getAttribute('aria-expanded')).toBe('true');
  });
  it('a station sheet that opens under the status sheet (a locate fix, a bus stop) stays; Back closes the status sheet and then the station sheet', async () => {
    h.statusOn = true;
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await renderApp();
    await closeSidebar();
    fireEvent.click(screen.getByRole('button', { name: /^Service status:/ }));
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.37, 39.47], accuracy: 10, nearestStation: null, distanceMetres: null, fetchedAt: 1, updatedAt: 1 }, 1));
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Service status' })).toBeTruthy();
    await back();
    expect(screen.queryByRole('complementary', { name: 'Service status' })).toBeNull();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    await back();
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });
  it('waits with a modal open (feedback) and shows once it is closed', async () => {
    await renderApp({ ready: false });
    await closeSidebar();
    fireEvent.click(screen.getByText('open-feedback'));
    await act0(() => h.map.onReady());
    expect(card()).toBeNull();
    await back();
    expect(card()).toBeTruthy();
  });
  it("shows over the Where you're at sheet, which the app opens with, and an App render keeps the focus on Later", async () => {
    await renderApp({ ready: false });
    await closeSidebar();
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.37, 39.47], accuracy: 10, nearestStation: null, distanceMetres: null, fetchedAt: 1, updatedAt: 1 }, 1));
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(card()).toBeNull();
    await act0(() => h.map.onReady());
    expect(card()).toBeTruthy();
    const later = screen.getByText('Later');
    later.focus();
    await act0(() => h.auto.onFix({ status: 'located', coordinates: [-0.371, 39.47], accuracy: 10, nearestStation: null, distanceMetres: null, fetchedAt: 2, updatedAt: 2 }, 1));
    expect(document.activeElement).toBe(later);
  });
  it('waits while the Flight Board is open and shows once it is closed', async () => {
    window.history.replaceState({}, '', '/?mode=flights');
    await renderApp();
    await closeSidebar();
    expect(screen.getByTestId('flight-board')).toBeTruthy();
    expect(card()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' }));
    await act0(() => new Promise((r) => setTimeout(r, 300))); // the sheet's dismiss animation
    expect(screen.queryByTestId('flight-board')).toBeNull();
    expect(card()).toBeTruthy();
  });
  it('waits with the search open', async () => {
    await renderApp({ ready: false });
    await closeSidebar();
    fireEvent.click(document.querySelector('.ss-search'));
    await act0(() => h.map.onReady());
    expect(card()).toBeNull();
    fireEvent.click(document.querySelector('.ss-search'));
    await act0(async () => {});
    expect(card()).toBeTruthy();
  });
  it('waits on a trip and with a stop sheet open, then shows when both are gone', async () => {
    await renderApp({ ready: false });
    await closeSidebar();
    await act0(() => h.map.onSelectBusStop(STOP));
    await act0(() => h.board.onJourneyOverlayChange({ onTrip: true, view: 'trip' }));
    await act0(() => h.map.onReady());
    expect(updateCalls()).toHaveLength(1);
    expect(card()).toBeNull();
    await act0(() => h.board.onJourneyOverlayChange(null));
    expect(card()).toBeNull(); // the stop sheet is still open
    fireEvent.click(screen.getByText('x-stop'));
    await act0(async () => {});
    expect(card()).toBeTruthy();
  });
  it('Android Back closes the card without leaving the app', async () => {
    await renderApp();
    await closeSidebar();
    expect(card()).toBeTruthy();
    await back();
    expect(card()).toBeNull();
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
    // The dot stays on the menu row after the card is gone.
    expect(screen.getByTestId('row').textContent).toBe('update');
    expect(document.querySelector('.sidebar-toggle-btn .update-dot')).toBeTruthy();
  });
  it('prompts a version only once: a restart neither asks again nor prompts again', async () => {
    await renderApp();
    await closeSidebar();
    fireEvent.click(screen.getByText('Later'));
    cleanup();
    await renderApp();
    await closeSidebar();
    expect(updateCalls()).toHaveLength(1);
    expect(card()).toBeNull();
    expect(screen.getByTestId('row').textContent).toBe('update'); // the dot survives the restart without a request
  });
  it('does not prompt when the installed version is unreadable', async () => {
    CapApp.getInfo.mockRejectedValueOnce(new Error('x'));
    await renderApp();
    await closeSidebar();
    expect(updateCalls()).toHaveLength(0);
    expect(card()).toBeNull();
  });
});
