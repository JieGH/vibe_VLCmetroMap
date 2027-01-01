// @vitest-environment jsdom
// Android Back with a focused field (#485): a field is no layer of its own, a suggestion list is one. Boards, "To" field and Contact form are real.
import React, { useEffect } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, back: null, toSheet: vi.fn() }));
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async (name, fn) => { if (name === 'backButton') h.back = fn; return { remove() {} }; }), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./utils/platform', async (orig) => ({ ...(await orig()), isAndroid: () => true }));
vi.mock('./components/MapView', () => ({ default: (p) => { h.map = p; return <div data-testid="map" />; } }));
vi.mock('./components/Sidebar', () => ({ default: (p) => <button onClick={p.onOpenFeedback}>open-feedback</button> }));
vi.mock('./components/StationPanel', async (orig) => {
  const { default: ToField } = await import('./components/journey/ToField');
  const { JOURNEY_BACK } = await import('./utils/androidBack');
  return {
    ...(await orig()), // the Flight Board's sheet takes its heights from here
    // The journey list: the real "To" field, and like JourneyUI a listener, added before any list opens, that goes back to the sheet.
    default: function SheetStub() {
      useEffect(() => {
        const onBack = (e) => { e.preventDefault(); h.toSheet(); };
        window.addEventListener(JOURNEY_BACK, onBack);
        return () => window.removeEventListener(JOURNEY_BACK, onBack);
      }, []);
      return <div data-testid="station-sheet"><ToField destination={{ name: 'Somewhere' }} onPick={() => {}} /></div>;
    },
  };
});
vi.mock('./components/SearchBar', () => ({ default: () => <input aria-label="search-overlay" autoFocus />, ResultOption: ({ children }) => <div role="option">{children}</div> }));
vi.mock('./components/DashboardBoard', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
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
import { App as CapApp } from '@capacitor/app';

const act0 = (fn) => act(async () => { await fn(); });
const tick = (ms = 20) => act0(() => new Promise((r) => setTimeout(r, ms)));
const back = async () => { await act0(() => h.back()); await tick(); };
const renderApp = async () => { await act0(() => { render(<App />); }); await tick(); };
const type = (el, value) => act0(() => { el.focus(); fireEvent.change(el, { target: { value } }); });
const focus = (el) => act0(() => el.focus());

afterEach(() => { cleanup(); vi.unstubAllGlobals(); h.toSheet.mockClear(); localStorage.clear(); window.history.replaceState({}, '', '/'); });

const boardCases = [
  ['Flight Board', () => act0(() => fireEvent.click(document.querySelector('.quick-access button[aria-label="Airport flights"]')))],
  ['Renfe board', () => act0(() => h.map.onSelectRenfeStation({ id: 'renfe:64200', name: 'Silla', lines: ['C1', 'C2'] }))],
];

describe.each(boardCases)('%s', (_, open) => {
  const field = () => screen.queryByRole('searchbox');
  const openBoard = async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await renderApp();
    await open();
    await vi.waitFor(() => expect(field()).not.toBeNull(), { timeout: 5000 });
  };

  it('with text in the focused field, the first Back clears it and the second closes the board', async () => {
    await openBoard();
    await type(field(), 'ma');
    await back();
    expect(field().value).toBe('');
    expect(document.activeElement).not.toBe(field());
    await back();
    await tick(320);
    expect(field()).toBeNull();
  });

  it('with the focused field empty, the first Back closes the board', async () => {
    await openBoard();
    await focus(field());
    await back();
    await tick(320);
    expect(field()).toBeNull();
  });
});

describe('the "To" field of the journey list', () => {
  const field = () => screen.getByTestId('to-field');
  const openSheet = async () => {
    await renderApp();
    await act0(() => h.map.onSelectStation({ properties: { name: 'Xativa', lines: [] }, geometry: { type: 'Point', coordinates: [-0.377, 39.467] } }, {}, undefined));
    await vi.waitFor(() => expect(screen.queryByTestId('to-field')).not.toBeNull(), { timeout: 5000 });
  };

  it('with the list on screen, the first Back closes only the list and the second goes back to the sheet', async () => {
    await openSheet();
    await type(field(), 'col');
    expect(screen.queryByRole('listbox')).not.toBeNull();
    await back();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).not.toBe(field());
    expect(h.toSheet).not.toHaveBeenCalled();
    await back();
    expect(h.toSheet).toHaveBeenCalledTimes(1);
  });

  it('focused with no list on screen, Back does what it does without focus', async () => {
    await openSheet();
    await focus(field());
    expect(screen.queryByRole('listbox')).toBeNull();
    await back();
    expect(document.activeElement).not.toBe(field());
    expect(h.toSheet).toHaveBeenCalledTimes(1);
  });
});

describe('one Back closes', () => {
  it('the search overlay with its field focused', async () => {
    await renderApp();
    await act0(() => fireEvent.click(document.querySelector('.search-field')));
    expect(document.activeElement).toBe(screen.getByLabelText('search-overlay'));
    await back();
    expect(screen.queryByLabelText('search-overlay')).toBeNull();
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
  });

  it('the Contact form with its field focused', async () => {
    await renderApp();
    await act0(() => fireEvent.click(screen.getByText('open-feedback')));
    await vi.waitFor(() => expect(document.querySelector('textarea')).not.toBeNull(), { timeout: 5000 });
    await type(document.querySelector('textarea'), 'hello');
    await back();
    await tick(320);
    expect(document.querySelector('textarea')).toBeNull();
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
  });
});
