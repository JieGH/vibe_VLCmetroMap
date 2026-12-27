// @vitest-environment jsdom
// The first-start question on reports (#406): after the welcome, before the location, closing it is no answer.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, board: null, auto: null, inspector: null, renfe: null, usage: null, visit: null, locators: 0, welcome: null }));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove() {} })), exitApp: vi.fn() } }));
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
      {p.onOpenFlights && <button onClick={p.onOpenFlights}>menu-flights</button>}
    </div>
  ),
}));
vi.mock('./components/FlightBoard', () => ({ default: () => <div data-testid="board" /> }));
vi.mock('./components/DashboardBoard', () => ({ default: () => <div data-testid="dashboard" /> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: (p) => { h.welcome = p.onComplete; return <div data-testid="welcome" />; } }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./components/journey/useJourneyTracking', () => ({ useJourneyTracking: () => vi.fn() }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; h.locators += 1; return { start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }; } }));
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
vi.mock('./utils/telemetry', () => ({
  setupIncidentReporting() {}, reportStationAccess() {}, reportApiTrouble() {},
  reportNormalUserVisit: (...a) => h.visit(...a),
  reportUsage: (...a) => h.usage(...a),
  usageStopName: (s) => (s?.network === 'metrobus' ? `MetroBus · ${s.name}` : s?.name ?? null),
  usageLineName: (l) => (l?.id ? `${l.network === 'metrobus' ? 'MetroBus' : 'EMT'} ${l.id}` : null),
}));
vi.mock('./utils/chunkReload', () => ({ isChunkLoadError: () => false, reloadOnceForNewBuild: () => false, setupChunkErrorRecovery() {} }));

import App from './App';

const act0 = (fn) => act(async () => { await fn(); });
const renderApp = async () => { await act0(async () => { render(<App />); }); await act0(async () => {}); };

beforeEach(() => {
  Object.keys(h).forEach((k) => { h[k] = null; });
  h.locators = 0;
  h.usage = vi.fn();
  h.visit = vi.fn();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});
afterEach(cleanup);

describe('the first-start reports card', () => {
  it('waits for the welcome, and the automatic location waits for the answer', async () => {
    await renderApp();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.locators).toBe(0);
    await act0(() => h.welcome());
    expect(screen.getByRole('dialog').textContent).toContain('Send usage reports?');
    expect(h.locators).toBe(0);
    await act0(() => fireEvent.click(screen.getByText('Allow')));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('xarxa_reports')).toBe('1');
    expect(localStorage.getItem('xarxa_reports_answered')).toBe('1');
    expect(h.locators).toBe(1);
  });

  it('Escape is no answer: nothing is stored, the location goes on', async () => {
    await renderApp();
    await act0(() => h.welcome());
    await act0(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('xarxa_reports')).toBeNull();
    expect(h.locators).toBe(1);
  });

  it('is not asked of someone who had switched reports off, and is asked of someone who had them on', async () => {
    localStorage.setItem('xarxa_reports', '0');
    await renderApp();
    await act0(() => h.welcome());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.locators).toBe(1);
    cleanup();
    h.locators = 0;
    localStorage.setItem('xarxa_reports', '1');
    await renderApp();
    await act0(() => h.welcome());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(h.locators).toBe(0);
  });
});
