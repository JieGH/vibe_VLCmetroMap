// @vitest-environment jsdom
// #385: the top bar's width is measured (only while the menu is closed) for the side panel of a sideways phone, and an open menu marks the app.
import React, { useEffect } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, sheet: null, back: null, mounts: 0, sheetMounts: 0, stationEscapes: 0 }));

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
      {p.onOpenFlights && <button onClick={p.onOpenFlights}>menu-flights</button>}
    </div>
  ),
}));
const FLIGHT_BACK = 'flightboard:back';
vi.mock('./components/FlightBoard', () => ({
  // A board with one layer of its own, an open flight, that takes a Back press first like the real one.
  default: function BoardStub() {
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
vi.mock('./components/ServiceStatusBar', () => ({ default: () => <div data-testid="status-host" /> })); // the sheet a board asks for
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
import { I18nProvider } from './i18n';

const act0 = (fn) => act(async () => { await fn(); });
let barWidth = 312;
let observed = [];
const bar = () => document.querySelector('.top-bar-container');
const app = () => document.querySelector('.app-container');

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  observed = [];
  vi.stubGlobal('ResizeObserver', class { constructor(cb) { this.cb = cb; } observe(el) { observed.push([el, this.cb]); } disconnect() {} unobserve() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect() { return { width: this.classList?.contains('top-bar-container') ? barWidth : 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; });
});
afterEach(() => { vi.useRealTimers(); cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the top bar and the menu on a wide window', () => {
  it('the menu starts closed and an open menu puts menu-open on the app', async () => {
    await act0(async () => { render(<App />); });
    expect(app().classList.contains('menu-open')).toBe(false);
    await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
    expect(app().classList.contains('menu-open')).toBe(true);
    await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
    expect(app().classList.contains('menu-open')).toBe(false);
  });

  it('has no Status button, and the host of the status sheet is outside the bar', async () => {
    await act0(async () => { render(<App />); });
    expect([...bar().querySelectorAll('button')].filter((b) => /status/i.test(`${b.textContent} ${b.getAttribute('aria-label')}`))).toEqual([]);
    expect(bar().contains(screen.queryByTestId('status-host'))).toBe(false);
  });

  it('--top-bar-width is the bar measured with the menu closed, and an open menu does not change it', async () => {
    await act0(async () => { render(<App />); });
    expect(bar().classList.contains('sidebar-collapsed')).toBe(true);
    expect(app().style.getPropertyValue('--top-bar-width')).toBe('312px');
    barWidth = 340;
    await act0(() => observed.find(([el]) => el === bar())[1]());
    expect(app().style.getPropertyValue('--top-bar-width')).toBe('340px');
    await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
    expect(bar().classList.contains('sidebar-open')).toBe(true);
    barWidth = 500;
    await act0(() => observed.find(([el]) => el === bar())[1]());
    expect(app().style.getPropertyValue('--top-bar-width')).toBe('340px');
  });

  // #409: one function in App closes the menu where it would cover the panel (menuCoversPanel); wide windows keep it (ADR-0031).
  const openMenu = async () => {
    await act0(async () => { render(<App />); });
    await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
    expect(screen.getByTestId('sidebar').dataset.open).toBe('true');
  };
  const menuIsOpen = () => screen.getByTestId('sidebar').dataset.open === 'true';
  const pick = { Nord: () => screen.getByLabelText(/Nord/), Airport: () => screen.getAllByLabelText(/Airport/i)[0], search: () => document.querySelector('.ss-search') };

  describe('on a narrow window', () => {
    const width = window.innerWidth;
    beforeEach(() => { window.innerWidth = 500; });
    afterEach(() => { window.innerWidth = width; });

    it.each(['Nord', 'Airport', 'search'])('opening %s closes the open menu', async (name) => {
      await openMenu();
      await act0(() => fireEvent.click(pick[name]()));
      expect(menuIsOpen()).toBe(false);
    });

    it('Airport again, with the Flight Board already open under the menu, closes the menu', async () => {
      await act0(async () => { render(<App />); });
      await act0(() => fireEvent.click(pick.Airport()));
      expect(screen.getByTestId('board')).toBeTruthy();
      await act0(() => fireEvent.click(screen.getByText('toggle-sidebar')));
      expect(menuIsOpen()).toBe(true);
      await act0(() => fireEvent.click(pick.Airport()));
      expect(menuIsOpen()).toBe(false);
    });
  });

  it('on a wide window opening a board keeps the menu open', async () => {
    window.innerWidth = 1440;
    await openMenu();
    await act0(() => fireEvent.click(pick.Airport()));
    await act0(() => fireEvent.click(pick.Nord()));
    expect(menuIsOpen()).toBe(true);
  });
});

// #411: the OpenStreetMap credit and the locate button lift over the sheet on top, however late its board mounts.
describe('the map credit', () => {
  const credit = () => document.querySelector('.map-credit');
  const stack = () => document.querySelector('.bottom-stack');
  const lifts = () => [credit(), stack()].map((n) => n.style.getPropertyValue('--sheet-lift'));
  const frames = () => act0(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  const board = (cls, height, host = app()) => {
    const el = document.createElement('aside');
    el.className = `station-panel ${cls}`;
    el.dataset.landscape = 'false';
    el.getBoundingClientRect = () => ({ width: 366, height, top: 0, left: 0, right: 366, bottom: height });
    host.append(el);
    return el;
  };

  it.each([['es', 'Colaboradores'], ['ca', 'Contribuïdors'], ['en', 'OpenStreetMap contributors']])('is a link to the licence, labelled in %s', async (lang, label) => {
    localStorage.setItem('metro_valencia_language', lang);
    await act0(async () => { render(<I18nProvider><App /></I18nProvider>); });
    expect(credit().getAttribute('href')).toBe('https://www.openstreetmap.org/copyright');
    expect(credit().getAttribute('aria-label')).toContain(label);
    expect(credit().textContent).toBe('© OpenStreetMap');
  });

  it('lifts with the locate button over a board that mounts long after one second, follows a swap, and drops on close', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] });
    await act0(async () => { render(<App />); });
    expect(lifts()).toEqual(['', '']);
    await act0(() => vi.advanceTimersByTimeAsync(5000)); // nothing open: a retry loop would have given up by now
    const bus = board('bus-stop-board', 300);
    await act0(() => vi.advanceTimersByTimeAsync(50));
    expect(lifts()).toEqual(['300.0px', '300.0px']);
    const renfe = board('bus-stop-board', 420); // swap: the new sheet is on top
    bus.remove();
    await act0(() => vi.advanceTimersByTimeAsync(50));
    expect(lifts()).toEqual(['420.0px', '420.0px']);
    renfe.remove();
    await act0(() => vi.advanceTimersByTimeAsync(50));
    expect(lifts()).toEqual(['', '']);
    vi.useRealTimers();
  });

  it('lifts over the sheet that is visible, not the station sheet kept under the Flight Board', async () => {
    await act0(async () => { render(<App />); });
    board('station-sheet-under', 500).style.visibility = 'hidden';
    board('flight-board', 380);
    await frames();
    expect(lifts()).toEqual(['380.0px', '380.0px']);
  });
});
