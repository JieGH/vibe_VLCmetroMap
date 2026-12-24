// @vitest-environment jsdom
// Real App + real MapView over a fake MapLibre; sheets and network are stubs.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ maps: [], sheet: null, auto: null, locate: null, tracker: [] }));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl', () => {
  class M {
    constructor(o) {
      this.o = o; this.c = o.center.slice(); this.z = o.zoom; this.pad = { top: 0, right: 0, bottom: 0, left: 0 }; this.l = {}; this.markers = new Set(); this.style = {}; this.layers = {}; this.sources = {}; this.t = null;
      Object.defineProperty(o.container, 'clientWidth', { value: 400, configurable: true }); Object.defineProperty(o.container, 'clientHeight', { value: 800, configurable: true });
      h.maps.push(this); setTimeout(() => this.emit('style.load'), 20);
    }
    on(n, f) { (this.l[n] ||= []).push(f); return this; }
    once(n, f) { const g = (e) => { this.off(n, g); f(e); }; g.f = f; return this.on(n, g); }
    off(n, f) { this.l[n] = (this.l[n] || []).filter((x) => x !== f && x.f !== f); return this; }
    emit(n, e = {}) { [...(this.l[n] || [])].forEach((f) => f(e)); }
    getContainer() { return this.o.container; } getZoom() { return this.z; } getCenter() { return { lng: this.c[0], lat: this.c[1] }; } getPadding() { return this.pad; }
    s() { return 256 * 2 ** this.z / 360; }
    project(p) { const [x, y] = Array.isArray(p) ? p : [p.lng, p.lat]; const u = this.u(); return { x: u.x + (x - this.c[0]) * this.s(), y: u.y - (y - this.c[1]) * this.s() }; }
    u() { return { x: (this.pad.left + 400 - this.pad.right) / 2, y: (this.pad.top + 800 - this.pad.bottom) / 2 }; }
    unproject([x, y]) { const u = this.u(); return { lng: this.c[0] + (x - u.x) / this.s(), lat: this.c[1] - (y - u.y) / this.s() }; }
    easeTo({ center, zoom, padding, duration }) { if (center) this.c = center.slice(); if (zoom) this.z = zoom; if (padding) this.pad = padding; clearTimeout(this.t); this.t = setTimeout(() => { this.t = null; this.emit('moveend'); }, duration || 0); }
    fitBounds() {} isMoving() { return this.t !== null; }
    getBounds() { return { getEast: () => this.c[0] + 0.001, getWest: () => this.c[0] - 0.001, getNorth: () => this.c[1] + 0.001, getSouth: () => this.c[1] - 0.001 }; }
    isStyleLoaded() { return true; } setMinZoom() {} setStyle() {} remove() {}
    getLayer(i) { return this.layers[i]; } addLayer(l) { this.layers[l.id] = l; } getSource(i) { return this.sources[i]; } addSource(i) { this.sources[i] = { setData() {} }; }
    setFilter() {} setPaintProperty() {} setLayoutProperty() {} hasImage() { return true; } addImage() {} queryRenderedFeatures() { return []; }
  }
  class Marker {
    constructor({ element }) { this.e = element; } setLngLat(c) { this.c = c; this.e.dataset.c = JSON.stringify(c); return this; }
    addTo(m) { this.m = m; const w = document.createElement('div'); w.appendChild(this.e); this.w = w; m.o.container.appendChild(w); return this; } getElement() { return this.e; } remove() { this.w?.remove(); return this; }
  }
  class LngLatBounds { extend() { return this; } }
  return { Map: M, Marker, LngLatBounds, addProtocol() {}, setWorkerUrl() {} };
});
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove() {} })), exitApp: vi.fn() } }));
vi.mock('./services/trainTracker', () => ({ startTrainTracker: () => () => {} }));
vi.mock('./components/journey/useJourneyMapOverlay', () => ({ useJourneyMapOverlay: () => {} }));
vi.mock('./components/StationPanel', () => ({ default: (p) => { h.sheet = p; return <div data-testid="station-sheet"><button onClick={p.onClose}>x-station</button></div>; } }));
vi.mock('./components/BusStopBoard', () => ({ default: () => <div data-testid="stop-sheet" /> }));
vi.mock('./components/RenfeStationBoard', () => ({ default: () => null }));
vi.mock('./components/Sidebar', () => ({ default: (p) => <div><button onClick={p.onToggleSidebar}>toggle-sidebar</button><button onClick={p.onOpenDashboard}>open-dashboard</button></div> }));
vi.mock('./components/DashboardBoard', () => ({ default: (p) => <button onClick={p.onExit}>exit-dashboard</button> }));
vi.mock('./components/SearchBar', () => ({ default: () => null }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button onClick={p.onLocate}>locate</button> }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; return { start() {}, stop() {}, setReady() {}, interrupt: vi.fn() }; } }));
vi.mock('./services/userLocation', () => ({ locate: (o) => new Promise((resolve) => { h.locate = { o, resolve }; }), findNearestStation: () => null, NEAREST_STATION_RANGE_M: 2000 }));
vi.mock('./services/liveTracking', () => ({ createLiveTracker: () => ({ state: 'stopped', start(s) { h.tracker.push(['start', s?.coordinates]); }, stop() { h.tracker.push(['stop']); }, setForeground() {}, setNavigating() {} }), createLiveFixChannel: () => ({ publish() {}, get: () => null, subscribe: () => () => {} }) }));
vi.mock('./services/arrivalStore', () => ({ default: { subscribe: () => () => {}, isApiRefused: () => false, getStationArrivals() {} }, STATION_ID_MAP: {}, NETWORK_SYNC_INTERVAL_MS: 60000 }));
vi.mock('./services/trainPositionEngine', () => ({ default: { getLiveVehiclesFromMemory: () => [], renderState: new Map() } }));
vi.mock('./services/regionCheck', () => ({ startRegionCheck() {} }));
vi.mock('./services/apiTroubleWatch', () => ({ watchApiTrouble: () => () => {} }));
vi.mock('./services/useNetworkNotice', () => ({ useNetworkNotice: () => null }));
vi.mock('./utils/telemetry', () => ({ setupIncidentReporting() {}, reportNormalUserVisit() {}, reportStationAccess() {}, reportMapPin() {}, reportApiTrouble() {}, reportUsage() {}, usageStopName: () => null, usageLineName: () => null }));
vi.stubGlobal('fetch', async () => { throw new Error('offline'); });

import App from './App';

const STATION = { properties: { name: 'Benimaclet', lines: ['3'] }, geometry: { type: 'Point', coordinates: [-0.3600, 39.4850] } };
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const act0 = (fn) => act(async () => { await fn(); });
const COARSE = { status: 'located', coordinates: [-0.3774, 39.4699], accuracy: 450, fetchedAt: 1000, nearestStation: STATION, distance: 100 };
const FINE = { ...COARSE, coordinates: [-0.3820, 39.4699], accuracy: 8, isRefinement: true }; // about 395 m west
const dot = () => { const e = document.querySelector('.user-location-marker'); return e ? JSON.parse(e.dataset.c) : null; };
const hubAt = () => h.sheet.station.geometry.coordinates;
const near = (a, b) => Boolean(a) && Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
const start = async () => { render(<App />); for (let i = 0; i < 100 && !h.maps.length; i += 1) await wait(50); expect(h.maps.length).toBeGreaterThan(0); await wait(120); /* style.load */ };

beforeEach(() => { h.maps.length = 0; h.tracker.length = 0; h.sheet = null; window.history.replaceState({}, '', '/'); });
afterEach(cleanup);

describe('SH3 the accurate fix after a rough one', () => {
  for (const [label, delay] of [['control: 100 ms later', 100], ['3 s later', 3000]]) {
    it(`locate press, no touch of the map, accurate fix ${label}: dot and hub move to it`, async () => {
      await start();
      fireEvent.click(screen.getByText('locate'));
      await act0(() => h.locate.o.onProgressiveFix(COARSE));
      await wait(delay);
      await act0(() => h.locate.resolve(FINE));
      await wait(1500);
      expect({ dot: near(dot(), FINE.coordinates), hub: near(hubAt(), FINE.coordinates) }, JSON.stringify([dot(), hubAt(), h.tracker])).toEqual({ dot: true, hub: true });
    }, 10000);
  }
  it('launch fix, accurate fix 3 s later', async () => {
    await start();
    await act0(() => h.auto.onFix(COARSE, 1));
    await wait(3000);
    await act0(() => h.auto.onFix(FINE, 1));
    await wait(1500);
    expect({ dot: near(dot(), FINE.coordinates), hub: near(hubAt(), FINE.coordinates) }).toEqual({ dot: true, hub: true });
  }, 10000);
});

describe('SH4 a selection that exists before the map', () => {
  it('a station open when the dashboard is left is marked on the map again', async () => {
    await start();
    await act0(() => h.maps[0] && fireEvent.click([...document.querySelectorAll('.metro-stop-marker')].find((e) => e.title === 'Benimaclet')));
    expect(document.querySelector('.station-focus-node')).toBeTruthy();
    fireEvent.click(screen.getByText('open-dashboard'));
    fireEvent.click(screen.getByText('exit-dashboard'));
    await wait(200);
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(document.querySelector('.station-focus-node')).toBeTruthy();
  });
  it('the blue dot is back after the dashboard', async () => {
    await start();
    await act0(() => h.auto.onFix(COARSE, 1));
    expect(dot()).toBeTruthy();
    fireEvent.click(screen.getAllByText('toggle-sidebar')[0]);
    fireEvent.click(screen.getByText('open-dashboard'));
    fireEvent.click(screen.getByText('exit-dashboard'));
    await wait(200);
    expect(dot()).toBeTruthy();
  });
});
