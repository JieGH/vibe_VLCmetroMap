// @vitest-environment jsdom
// Back on the website in an Android browser (#487): a fake CloseWatcher stands for the browser's Back.
import React, { useEffect, useState } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, native: false, movedTo: null }));
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async (name, fn) => { if (name === 'backButton') h.back = fn; return { remove() {} }; }), exitApp: vi.fn(), minimizeApp: vi.fn() },
}));
vi.mock('./components/MapView', () => ({ default: (p) => { h.map = p; return <div data-testid="map" />; } }));
vi.mock('./components/Sidebar', () => ({ default: (p) => <><button onClick={p.onOpenAppDownload}>open-invite</button><button onClick={() => p.onOpenAbout()}>open-about</button><button onClick={p.onToggleSidebar}>toggle-sidebar</button></> }));
// The three sheets a trip can run in share one stub.
function SheetStub(p) {
  return <div data-testid="station-sheet"><button onClick={() => p.onJourneyOverlayChange({ onTrip: true })}>start-trip</button><button onClick={p.onClose}>close-sheet</button><button onClick={(e) => openBoardStatus({ id: 'b', opener: e.currentTarget, network: 'emt', board: {} })}>ask-status</button></div>;
}
vi.mock('./components/StationPanel', async (orig) => ({
  ...(await orig()), // the Flight Board's sheet takes its heights from here
  default: (p) => <SheetStub {...p} />,
}));
vi.mock('./components/BusStopBoard', () => ({ default: (p) => <SheetStub {...p} /> }));
vi.mock('./components/RenfeStationBoard', () => ({ default: (p) => <SheetStub {...p} /> }));
// A board with two layers of its own, an open flight over a search text, that answer Back like the real ones.
vi.mock('./components/FlightBoard', () => ({
  default: function BoardStub() {
    const [steps, setSteps] = useState(['text', 'flight']);
    useEffect(() => {
      const onBack = (e) => { if (!steps.length) return; e.preventDefault(); setSteps(steps.slice(0, -1)); };
      window.addEventListener('flightboard:back', onBack);
      return () => window.removeEventListener('flightboard:back', onBack);
    }, [steps]);
    return <div data-testid="board">{steps.join(' ')}</div>;
  },
}));
vi.mock('./components/SearchBar', () => ({ default: () => <input aria-label="search-overlay" autoFocus />, ResultOption: ({ children }) => <div role="option">{children}</div> }));
vi.mock('./components/DashboardBoard', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: (p) => <button onClick={p.onComplete}>start</button> }));
vi.mock('./utils/movedNotice', () => ({ newAddressFor: () => h.movedTo, MOVED_REMIND_MS: 3600000 }));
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
import { openBoardStatus, useBoardStatusOpen } from './services/boardStatus';
import { App as CapApp } from '@capacitor/app';

const ANDROID = 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

let watchers = [];
class FakeCloseWatcher {
  constructor() { this.live = true; watchers.push(this); }
  destroy() { this.live = false; }
}
const live = () => watchers.filter((w) => w.live);
// The browser's Back: the newest watcher is used up and told. Without one the press leaves the site, so false.
const press = () => {
  const w = live().at(-1);
  if (!w) return false;
  w.live = false;
  w.onclose();
  return true;
};

const act0 = (fn) => act(async () => { await fn(); });
const tick = (ms = 20) => act0(() => new Promise((r) => setTimeout(r, ms)));
const back = async () => { let used; await act0(() => { used = press(); }); await tick(); return used; };
const click = async (target) => { await act0(() => fireEvent.click(typeof target === 'string' ? screen.getByText(target) : target)); await tick(); };
const userAgent = (ua) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
const renderApp = async ({ welcome = false } = {}) => {
  await act0(() => { render(<App />); });
  await tick();
  if (!welcome) await click('start');
};
const selectStation = () => act0(() => h.map.onSelectStation({ properties: { name: 'Xativa', lines: [] }, geometry: { type: 'Point', coordinates: [-0.377, 39.467] } }, {}, undefined));
const openSheet = async (select = selectStation) => {
  await select();
  await vi.waitFor(() => expect(screen.queryByTestId('station-sheet')).not.toBeNull(), { timeout: 5000 });
};
const invite = () => document.getElementById('beta-invite-title');
const notice = () => document.getElementById('moved-notice-title');

beforeEach(() => {
  watchers = [];
  h.native = false;
  h.movedTo = null;
  window.CloseWatcher = FakeCloseWatcher;
  userAgent(ANDROID);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(CapApp.minimizeApp).mockClear();
  delete window.CloseWatcher;
  localStorage.clear(); window.history.replaceState({}, '', '/');
});

describe('the watcher', () => {
  it('is there once while a layer is open, and not with nothing open', async () => {
    await renderApp();
    expect(live()).toHaveLength(0);
    await openSheet();
    await click('open-about');
    expect(live()).toHaveLength(1);
    await back();
    expect(live()).toHaveLength(1);
    await back();
    expect(live()).toHaveLength(0);
    expect(screen.queryByTestId('station-sheet')).toBeNull();
    expect(await back()).toBe(false);
    expect(CapApp.minimizeApp).not.toHaveBeenCalled();
  });
});

// The sheet of a Board Status Button (ADR-0037): ServiceStatusBar is a stub here, so the store is read.
describe('Back with a board’s status sheet open', () => {
  let asked;
  const Probe = () => { asked = useBoardStatusOpen(); return null; };
  it('closes only the sheet, gives the focus back, and then the board', async () => {
    render(<Probe />);
    await renderApp();
    await openSheet();
    await click('ask-status');
    expect(asked).toBe(true);
    await back();
    expect(asked).toBe(false);
    expect(screen.queryByTestId('station-sheet')).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByText('ask-status'));
    await back();
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });

  it('goes with a pick', async () => {
    render(<Probe />);
    await renderApp();
    await openSheet();
    await click('ask-status');
    await selectStation();
    expect(asked).toBe(false);
  });
});

describe('the watcher follows the layers', () => {
  it('is new after an inner step that changes nothing in App', async () => {
    await renderApp();
    await click('open-about');
    const first = live()[0];
    const inner = (e) => e.preventDefault(); // About going from its sources back to its first page
    window.addEventListener('about:back', inner);
    await back();
    window.removeEventListener('about:back', inner);
    expect(live()).toHaveLength(1);
    expect(live()[0]).not.toBe(first);
  });

  it('is destroyed when the last layer closes by its own button', async () => {
    await renderApp();
    await openSheet();
    expect(live()).toHaveLength(1);
    await click('close-sheet');
    expect(live()).toHaveLength(0);
    expect(watchers).toHaveLength(1);
  });

  // Chrome 133: a page left with a live watcher makes Back ignore the watchers of every later page in that tab (#488).
  it('is gone when the page is left, and back when the page returns from the cache', async () => {
    await renderApp();
    await openSheet();
    await act0(() => window.dispatchEvent(new Event('pagehide')));
    expect(live()).toHaveLength(0);
    await act0(() => window.dispatchEvent(new Event('pageshow')));
    expect(live()).toHaveLength(1);
    expect(screen.queryByTestId('station-sheet')).not.toBeNull();
  });

  it('takes two Backs with nothing between them', async () => {
    await renderApp();
    await openSheet();
    await click('open-about');
    let used;
    await act0(() => { used = [press(), press()]; });
    await tick();
    expect(used).toEqual([true, true]);
    expect(screen.queryByTestId('station-sheet')).toBeNull();
    expect(live()).toHaveLength(0);
  });
});

describe('no watcher', () => {
  it.each([
    ['a desktop browser', () => userAgent(DESKTOP)],
    ['an iPhone', () => userAgent(IPHONE)],
    ['the native app', () => { h.native = true; }],
    ['a browser without CloseWatcher', () => { delete window.CloseWatcher; }],
  ])('in %s', async (_, set) => {
    set();
    await renderApp();
    await openSheet();
    expect(watchers).toHaveLength(0);
  });

  it('on the welcome screen, even with a board restored behind it', async () => {
    window.history.replaceState({}, '', '/?mode=flights');
    await renderApp({ welcome: true });
    expect(watchers).toHaveLength(0);
    await click('start');
    expect(live()).toHaveLength(1);
  });
});

describe('the Flight Board', () => {
  const openButton = () => document.querySelector('.quick-access button[aria-label="Airport flights"]');
  const board = () => screen.queryByTestId('board');
  // The lazy board can be in the page before its Back listener is: the tick runs its effects.
  const boardUp = async () => { await vi.waitFor(() => expect(board()).not.toBeNull(), { timeout: 5000 }); await tick(); };
  const landed = () => vi.waitFor(() => expect(window.history.state?.flightBoard).toBeFalsy(), { timeout: 5000 });

  it('closes the flight, then the text, then the board, using one history step', async () => {
    window.history.replaceState({ before: true }, '', '/?lang=en');
    await renderApp();
    await click(openButton());
    await boardUp();
    const step = vi.spyOn(window.history, 'back');
    await back();
    expect(board().textContent).toBe('text');
    await back();
    expect(board().textContent).toBe('');
    expect(step).not.toHaveBeenCalled();
    await back();
    await landed();
    await tick(320);
    expect(board()).toBeNull();
    expect(step).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?lang=en');
    expect(window.history.state).toEqual({ before: true });
    expect(live()).toHaveLength(0);
  });

  it('takes fast Backs through its steps and leaves the site only after the board', async () => {
    await renderApp();
    await click(openButton());
    await boardUp();
    const step = vi.spyOn(window.history, 'back');
    let used;
    await act0(() => { used = [press(), press()]; }); // the flight, the text
    expect(used).toEqual([true, true]);
    await tick();
    await act0(() => { used = [press(), press()]; });
    expect(used).toEqual([true, false]); // the second is the browser's own
    await landed();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('opened from a ?mode=flights link closes without leaving the page', async () => {
    window.history.replaceState({}, '', '/?mode=flights');
    await renderApp();
    await boardUp();
    const step = vi.spyOn(window.history, 'back');
    await back();
    await back();
    await back();
    await tick(320);
    expect(board()).toBeNull();
    expect(step).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });
});

describe('a trip', () => {
  it.each([
    ['Metro', selectStation],
    ['bus stop', () => act0(() => h.map.onSelectBusStop({ id: '1', name: 'Colón', coordinates: [-0.37, 39.47] }))],
    ['Renfe', () => act0(() => h.map.onSelectRenfeStation({ id: 'renfe:65000', name: 'Nord', coordinates: [-0.377, 39.466] }))],
  ])('on the %s sheet asks first on Back, and the next Back keeps it', async (_, select) => {
    await renderApp();
    await openSheet(select);
    await click('start-trip');
    await back();
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
    await back();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByTestId('station-sheet')).not.toBeNull();
    expect(live()).toHaveLength(1);
  });
});

describe('the pop-ups', () => {
  it('Back closes the tester pop-up from the menu first, like Not now', async () => {
    await renderApp();
    await openSheet();
    await click('open-invite');
    await act0(() => document.getElementById('beta-invite-email').focus());
    await back();
    expect(invite()).toBeNull();
    expect(screen.queryByTestId('station-sheet')).not.toBeNull();
    expect(localStorage.getItem('metro_valencia_beta_invite_answered')).toBe('1');
    expect(live()).toHaveLength(1);
  });

  it('the tester pop-up that opens by itself has a watcher, which Not now destroys', async () => {
    await renderApp();
    await act0(() => h.map.onReady?.());
    // The watcher, not the dialog: the pop-up is in the page before App has heard of it.
    await vi.waitFor(() => expect(live()).toHaveLength(1), { timeout: 8000 });
    expect(invite()).not.toBeNull();
    await back();
    expect(invite()).toBeNull();
    expect(live()).toHaveLength(0);
  }, 15000);

  it('Back closes the notice that the site has moved, and watches again when it returns', async () => {
    h.movedTo = 'https://xarxa.net/';
    await renderApp();
    expect(notice()).not.toBeNull();
    expect(live()).toHaveLength(1);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    await back();
    expect(notice()).toBeNull();
    expect(live()).toHaveLength(0);
    // An hour later, without waiting for it.
    const [remind] = timers.mock.calls.find(([, ms]) => ms === 3600000);
    await act0(() => remind());
    expect(notice()).not.toBeNull();
    expect(live()).toHaveLength(1);
  });
});
