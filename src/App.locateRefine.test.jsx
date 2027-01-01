// @vitest-environment jsdom
// Real App + real MapView over a fake MapLibre; sheets and network are stubs.
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ maps: [], sheet: null, auto: null, locate: null, tracker: [], pub: [], eases: [], styleDelay: 20, onAnchor: null, interrupt: null }));
vi.mock('./utils/webgl2', () => ({ webgl2Supported: () => true })); // jsdom has no WebGL2
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl', () => {
  class M {
    constructor(o) {
      this.o = o; this.c = o.center.slice(); this.z = o.zoom; this.pad = { top: 0, right: 0, bottom: 0, left: 0 }; this.l = {}; this.markers = new Set(); this.style = {}; this.layers = {}; this.sources = {}; this.t = null;
      Object.defineProperty(o.container, 'clientWidth', { value: 400, configurable: true }); Object.defineProperty(o.container, 'clientHeight', { value: 800, configurable: true });
      h.maps.push(this); setTimeout(() => this.emit('style.load'), h.styleDelay);
    }
    on(n, f) { (this.l[n] ||= []).push(f); return this; }
    once(n, f) { const g = (e) => { this.off(n, g); f(e); }; g.f = f; return this.on(n, g); }
    off(n, f) { this.l[n] = (this.l[n] || []).filter((x) => x !== f && x.f !== f); return this; }
    emit(n, e = {}) { [...(this.l[n] || [])].forEach((f) => f(e)); }
    getContainer() { return this.o.container; } getZoom() { return this.z; } getBearing() { return this.b || 0; } getCenter() { return { lng: this.c[0], lat: this.c[1] }; } getPadding() { return this.pad; }
    s() { return 256 * 2 ** this.z / 360; }
    project(p) { const [x, y] = Array.isArray(p) ? p : [p.lng, p.lat]; const u = this.u(); return { x: u.x + (x - this.c[0]) * this.s(), y: u.y - (y - this.c[1]) * this.s() }; }
    u() { return { x: (this.pad.left + 400 - this.pad.right) / 2, y: (this.pad.top + 800 - this.pad.bottom) / 2 }; }
    unproject([x, y]) { const u = this.u(); return { lng: this.c[0] + (x - u.x) / this.s(), lat: this.c[1] - (y - u.y) / this.s() }; }
    // An ease runs over time and, like MapLibre's _stop, ends with a moveend when something interrupts it.
    tick() { const a = this.a; if (!a) return; const k = Math.min(1, (Date.now() - a.t0) / a.d); const mix = (x, y) => x + (y - x) * k; this.c = [mix(a.c0[0], a.c1[0]), mix(a.c0[1], a.c1[1])]; this.z = mix(a.z0, a.z1); this.pad = Object.fromEntries(Object.keys(a.p1).map((q) => [q, mix(a.p0[q] || 0, a.p1[q] || 0)])); this.emit('move'); if (k === 1) this.end(); }
    end() { if (!this.a) return; clearInterval(this.a.iv); this.a = null; this.t = null; this.emit('moveend', {}); }
    easeTo({ center, zoom, padding, duration, bearing, easeId }) { this.end(); h.eases.push({ center, zoom, bearing, easeId }); this.b = bearing ?? this.b; this.t = 1; this.a = { t0: Date.now(), d: duration || 1, c0: this.c.slice(), c1: center || this.c.slice(), z0: this.z, z1: zoom ?? this.z, p0: this.pad, p1: padding || this.pad }; this.emit('movestart', {}); this.a.iv = setInterval(() => this.tick(), 16); }
    // A hand gesture: its events carry originalEvent. `hold` keeps the finger down.
    hand(dLng, zoom, hold) { this.end(); const e = { originalEvent: {} }; this.t = 1; this.emit('movestart', e); if (dLng) this.emit('dragstart', e); if (zoom) { this.emit('zoomstart', e); this.z = zoom; } this.c = [this.c[0] + dLng, this.c[1]]; this.emit('move', e); if (!hold) this.lift(); }
    lift() { this.t = null; this.emit('moveend', { originalEvent: {} }); }
    fitBounds() {} isMoving() { return this.t !== null; }
    getBounds() { return { getEast: () => this.c[0] + 0.001, getWest: () => this.c[0] - 0.001, getNorth: () => this.c[1] + 0.001, getSouth: () => this.c[1] - 0.001 }; }
    isStyleLoaded() { return true; } getMinZoom() { return 1; } getMaxZoom() { return 22; } isZooming() { return false; } setMinZoom() {} setStyle() {} remove() {}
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
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove() {} })), exitApp: vi.fn(), minimizeApp: vi.fn() } }));
vi.mock('./services/trainTracker', () => ({ startTrainTracker: () => () => {} }));
vi.mock('./components/journey/useJourneyMapOverlay', () => ({ useJourneyMapOverlay: () => {} }));
vi.mock('./components/StationPanel', () => ({ default: (p) => { h.sheet = p; return <div data-testid="station-sheet"><button onClick={p.onClose}>x-station</button></div>; } }));
vi.mock('./components/BusStopBoard', () => ({ default: () => <div data-testid="stop-sheet" /> }));
vi.mock('./components/RenfeStationBoard', () => ({ default: () => null }));
vi.mock('./components/Sidebar', () => ({ default: (p) => <div><button onClick={p.onToggleSidebar}>toggle-sidebar</button><button onClick={p.onOpenDashboard}>open-dashboard</button></div> }));
vi.mock('./components/DashboardBoard', () => ({ default: (p) => <button onClick={p.onExit}>exit-dashboard</button> }));
vi.mock('./components/SearchBar', () => ({ default: (p) => <div><button onClick={() => p.onSelectStation(STATION_PICK)}>pick</button><button onClick={() => p.onSelectBusLine({ id: '1', line: '1', name: 'Line 1', directions: [], stops: [] })}>pick-line</button></div> }));
vi.mock('./components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('./components/MovedNotice', () => ({ default: () => null }));
vi.mock('./components/ServiceStatusBar', () => ({ default: () => null }));
vi.mock('./components/LocateButton', () => ({ default: (p) => <button data-mode={p.mode} data-state={p.state} onClick={p.onLocate}>locate</button> }));
vi.mock('./services/autoLocate', () => ({ createAutoLocator: (o) => { h.auto = o; return { start() {}, stop() {}, setReady() {}, interrupt: h.interrupt }; } }));
vi.mock('./services/userLocation', () => ({ locate: (o) => new Promise((resolve) => { h.locate = { o, resolve }; }), findNearestStation: () => null, NEAREST_STATION_RANGE_M: 2000 }));
vi.mock('./services/liveTracking', () => ({ IDLE_STOP_AFTER_MS: 600000, ANCHOR_RECOMPUTE_M: 45, createLiveTracker: (o) => (h.trk = o, h.onAnchor = o.onAnchor, { state: 'stopped', start(s) { h.tracker.push(['start', s?.coordinates]); }, stop() { h.tracker.push(['stop']); }, setForeground() {}, setNavigating() {} }), createLiveFixChannel: () => { let v = null; const l = new Set(); return { publish(f) { h.pub.push(f); v = f; l.forEach((x) => x(f)); }, get: () => v, subscribe: (f) => { l.add(f); return () => l.delete(f); } }; } }));
vi.mock('./services/arrivalStore', () => ({ default: { subscribe: () => () => {}, isApiRefused: () => false, getStationArrivals() {} }, STATION_ID_MAP: {}, NETWORK_SYNC_INTERVAL_MS: 60000 }));
vi.mock('./services/trainPositionEngine', () => ({ default: { getLiveVehiclesFromMemory: () => [], renderState: new Map() } }));
vi.mock('./services/regionCheck', () => ({ startRegionCheck() {} }));
vi.mock('./services/apiTroubleWatch', () => ({ watchApiTrouble: () => () => {} }));
vi.mock('./services/useNetworkNotice', () => ({ useNetworkNotice: () => null }));
vi.mock('./utils/telemetry', () => ({ setupIncidentReporting() {}, reportNormalUserVisit() {}, reportStationAccess() {}, reportMapPin() {}, reportApiTrouble() {}, reportUsage() {}, usageStopName: () => null, usageLineName: () => null }));
vi.stubGlobal('fetch', async () => { throw new Error('offline'); });

const STATION_PICK = { properties: { name: 'Benimaclet', lines: ['3'] }, geometry: { type: 'Point', coordinates: [-0.3600, 39.4850] } };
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

beforeEach(() => { h.interrupt = vi.fn(); h.maps.length = 0; h.eases.length = 0; h.styleDelay = 20; h.tracker.length = 0; h.pub.length = 0; h.sheet = null; window.history.replaceState({}, '', '/'); });
afterEach(cleanup);

describe('the accurate fix after a rough one', () => {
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

describe('a selection that exists before the map', () => {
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

// The exact fix moves the camera and the hub only while the viewer has not touched the map since the press.
const m = () => h.maps.at(-1);
const vis = () => { const u = m().u(); const p = m().unproject([u.x, u.y]); return [p.lng, p.lat]; };
const metres = (a, b) => Math.round(Math.hypot((a[0] - b[0]) * 85900, (a[1] - b[1]) * 111200));
const rough = async () => { fireEvent.click(screen.getByText('locate')); await act0(() => h.locate.o.onProgressiveFix(COARSE)); };
const fine = async (f = FINE) => { await act0(() => h.locate.resolve(f)); };

describe('the exact fix and the viewer\'s hand', () => {
  it('an exact fix 500 ms after the rough one: the hub is published once, at the exact place', async () => {
    await start(); await rough(); await wait(500); await fine(); await wait(1500);
    expect(metres(hubAt(), FINE.coordinates)).toBeLessThan(15);
    expect(metres(vis(), FINE.coordinates)).toBeLessThan(15);
  }, 15000);
  it('a fix just after a quick drag, before its publish, leaves the camera and the hub where the hand put them', async () => {
    await start(); await rough(); await wait(2000); h.eases.length = 0;
    await act0(() => m().hand(0.003)); const at = vis(); await fine(); await wait(1500);
    expect(h.eases.length).toBe(0);
    expect(metres(vis(), at)).toBeLessThan(15);
    expect(metres(hubAt(), at)).toBeLessThan(15);
    expect(metres(dot(), FINE.coordinates)).toBeLessThan(15); // the blue dot always moves
  }, 15000);
  it('a finger that is down gets no ease under it', async () => {
    await start(); await rough(); await wait(2000); h.eases.length = 0;
    await act0(() => m().hand(0.003, 0, true)); await fine(); await wait(300);
    expect(h.eases.length).toBe(0);
    await act0(() => m().lift());
  }, 15000);
  for (const z of [12, 17]) it(`a zoom to ${z} is not undone by the exact fix`, async () => {
    await start(); await rough(); await wait(2000); h.eases.length = 0;
    await act0(() => m().hand(0, z)); await wait(1000); await fine(); await wait(1500);
    expect(h.eases.length).toBe(0);
    expect(m().z).toBe(z);
  }, 15000);
  it('with a journey plan open the exact fix does not pull a panned map back', async () => {
    await start(); await rough(); await wait(1500);
    await act0(() => h.sheet.onJourneyOpenChange(true));
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, fetchedAt: 2000 })); await wait(1000);
    await act0(() => m().hand(0.02)); await wait(500); const at = vis(); h.eases.length = 0;
    await fine({ ...FINE, fetchedAt: 2000 }); await wait(1000);
    expect(h.eases.length).toBe(0);
    expect(metres(vis(), at)).toBeLessThan(15);
  }, 15000);
  it('journey open, panned 1.7 km, exact fix, then a live fix: the camera stays where the hand put it', async () => {
    await start(); await rough(); await wait(1500);
    await act0(() => h.sheet.onJourneyOpenChange(true));
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, fetchedAt: 2000 })); await wait(1000);
    await act0(() => m().hand(0.02)); await wait(500); const at = vis(); h.eases.length = 0;
    await fine({ ...FINE, fetchedAt: 2000 }); await wait(1000);
    await act0(() => h.trk.onFix({ coordinates: [-0.3822, 39.4699], accuracy: 8, updatedAt: Date.now() })); await wait(1000);
    expect(h.eases.length).toBe(0);
    expect(metres(vis(), at)).toBeLessThan(15);
  }, 15000);
  it('a pan before the resume run does not count as a touch of that run', async () => {
    await start(); await act0(() => h.auto.onFix(COARSE, 1)); await wait(1500);
    await act0(() => m().hand(0.02)); await wait(500);
    fireEvent.click(screen.getByText('x-station')); await wait(300); // the viewer closes the sheets and leaves the app
    await act0(() => h.auto.onRun?.()); // the resume locate starts
    await act0(() => h.auto.onFix({ ...FINE, fetchedAt: 3000 }, 2)); await wait(1500);
    expect(metres(hubAt(), FINE.coordinates)).toBeLessThan(15);
  }, 15000);
  it('a pan during the resume run ends it: the real locator drops the exact fix, so the dot stays at the rough place', async () => {
    await start(); await act0(() => h.auto.onFix(COARSE, 1)); await wait(1500);
    await act0(() => h.auto.onRun?.());
    h.interrupt.mockClear();
    await act0(() => m().hand(0.02)); await wait(500); const at = vis();
    expect(h.interrupt).toHaveBeenCalled(); // autoLocate.interrupt() bumps its generation: no onFix follows
    expect(metres(vis(), at)).toBeLessThan(15);
    expect(metres(dot(), COARSE.coordinates)).toBeLessThan(15);
  }, 15000);
  it('a map tap between the two fixes: the exact fix still moves the blue dot', async () => {
    await start(); await rough(); await wait(1500);
    await act0(() => m().emit('click', { lngLat: { lng: -0.370, lat: 39.4725 }, point: { x: 1, y: 1 } })); await wait(1000);
    await fine(); await wait(1000);
    expect(metres(dot(), FINE.coordinates)).toBeLessThan(15);
  }, 15000);
  it('a zoom in place before the pin publishes, then the exact fix: sheet, hub and green pin agree', async () => {
    await start(); await rough(); await wait(500);
    await act0(() => m().hand(0, 17)); await wait(1500); await fine(); await wait(1500);
    expect(metres(h.sheet.userLocation.coordinates, hubAt())).toBeLessThan(15);
    expect(metres(vis(), hubAt())).toBeLessThan(15);
  }, 15000);
  it('journey open, panned 1.7 km, the same rough result delivered again, then a live fix: the camera stays', async () => {
    await start(); await rough(); await wait(1500);
    await act0(() => h.sheet.onJourneyOpenChange(true));
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, fetchedAt: 2000 })); await wait(1000);
    await act0(() => m().hand(0.02)); await wait(500); const at = vis(); h.eases.length = 0;
    await fine({ ...COARSE, fetchedAt: 2000 }); await wait(1000); // stage 2 gave no better fix: the rough one again, no isRefinement
    await act0(() => h.trk.onFix({ coordinates: [-0.3822, 39.4699], accuracy: 8, updatedAt: Date.now() })); await wait(1000);
    expect(h.eases.length).toBe(0);
    expect(metres(vis(), at)).toBeLessThan(15);
  }, 15000);
  it('a walking update after the exact fix never moves the camera', async () => {
    await start(); await rough(); await fine(); await wait(200); const n = h.eases.length; // before the pin publish
    await act0(() => h.onAnchor({ coordinates: [-0.3720, 39.4699], accuracy: 8, updatedAt: Date.now() }));
    await wait(300);
    expect(h.eases.length).toBe(n);
  }, 15000);
  it('a station searched before the style loads is not pulled back when the style loads', async () => {
    h.styleDelay = 1500;
    render(<App />); for (let i = 0; i < 100 && !h.maps.length; i += 1) await wait(50);
    await act0(() => fireEvent.click(document.querySelector('.ss-search')));
    await act0(() => fireEvent.click(screen.getByText('pick'))); await wait(600);
    await act0(() => m().hand(0.02)); const at = vis();
    for (let i = 0; i < 8; i += 1) await wait(500); // separate acts, so the style.load state change is flushed in between
    expect(metres(vis(), at)).toBeLessThan(15);
  }, 15000);
  it('after the dashboard the centre pin sits where the sheet lists', async () => {
    await start(); await rough(); await wait(1500); await fine(); await wait(1500);
    const hub = hubAt();
    fireEvent.click(screen.getByText('open-dashboard')); fireEvent.click(screen.getByText('exit-dashboard'));
    for (let i = 0; i < 6; i += 1) await wait(300); // separate acts, so the new map's style.load is flushed in between
    expect(metres(vis(), hub)).toBeLessThan(15);
  }, 15000);
  describe('outside the map region (#429)', () => {
    const MADRID = [-3.7038, 40.4168];
    const OUTSIDE = { status: 'outsideRegion', coordinates: null, nearestStation: null };
    it('the button from Madrid: one notice, no dot, no hub, no camera move', async () => {
      await start(); const n = h.eases.length;
      fireEvent.click(screen.getByText('locate'));
      await act0(() => h.locate.resolve(OUTSIDE)); await wait(300);
      expect(screen.getAllByText(/outside the area Xarxa covers/i)).toHaveLength(1);
      expect(dot()).toBeNull(); expect(h.sheet).toBeNull(); expect(h.eases.length).toBe(n);
    });
    it('at start the app tells once through onOutside, and moves nothing', async () => {
      await start(); const n = h.eases.length;
      await act0(() => h.auto.onOutside()); await wait(300);
      expect(screen.getAllByText(/outside the area Xarxa covers/i)).toHaveLength(1);
      expect(dot()).toBeNull(); expect(h.sheet).toBeNull(); expect(h.eases.length).toBe(n);
    });
    it('a live fix in Madrid does not move the dot or the camera; the next one inside does', async () => {
      await start(); await rough(); await fine(); await wait(1000);
      const at = dot(); h.eases.length = 0; h.pub.length = 0;
      await act0(() => h.trk.onFix({ coordinates: MADRID, accuracy: 8, updatedAt: Date.now() })); await wait(300);
      await act0(() => h.onAnchor({ coordinates: MADRID, accuracy: 8, updatedAt: Date.now() })); await wait(300);
      expect(dot()).toEqual(at); expect(h.eases.length).toBe(0); expect(h.pub).toEqual([]);
      await act0(() => h.trk.onFix({ coordinates: [-0.3720, 39.4699], accuracy: 8, updatedAt: Date.now() })); await wait(300);
      expect(h.pub.length).toBe(1);
    });
  });
});

describe('"centred" for Heading-up (#546)', () => {
  afterEach(() => { delete window.matchMedia; });

  it('stays after the centre pin publishes itself, and a hand ends it', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }); // a finger
    const now = { fetchedAt: Date.now() }; // the fixtures' fixes are old, and an old dot is located again
    await start();
    fireEvent.click(screen.getByText('locate'));
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, ...now }));
    await fine({ ...FINE, ...now }); await wait(1500);
    expect(screen.getByText('locate').dataset.mode).toBe('centred');
    await act0(() => h.maps.at(-1).hand(0.002));
    await wait(100);
    expect(screen.getByText('locate').dataset.mode).toBeUndefined();
  });
});

describe('the walk and the ends of Heading-up (#546)', () => {
  beforeEach(() => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    window.DeviceOrientationEvent ??= class extends Event {};
  });
  afterEach(() => { delete window.matchMedia; });

  const compass = () => act(async () => {
    const e = new Event('deviceorientationabsolute');
    Object.assign(e, { absolute: true, alpha: 270, beta: 0, gamma: 0 });
    window.dispatchEvent(e);
    await new Promise((r) => setTimeout(r, 200));
  });
  const locateButton = () => screen.getByText('locate');
  const headingUp = () => Boolean(document.querySelector('[data-heading-up]'));
  const walk = async (lng) => { await act0(() => h.trk.onFix({ coordinates: [lng, 39.4699], accuracy: 8, updatedAt: Date.now() })); await wait(100); };
  const turnedOn = async () => {
    const now = { fetchedAt: Date.now() }; // an old dot is located again instead
    await start();
    fireEvent.click(locateButton());
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, ...now }));
    await fine({ ...FINE, ...now }); await wait(1500);
    fireEvent.click(locateButton());
    await compass();
    expect(locateButton().dataset.mode).toBe('headingUp');
  };

  it('a walk past 45 m moves the sheet to the dot and keeps Heading-up; a shorter one does not', async () => {
    await turnedOn();
    const at = hubAt();
    await walk(FINE.coordinates[0] - 0.0003); // 26 m
    expect(hubAt()).toEqual(at);
    await walk(FINE.coordinates[0] - 0.002); // 170 m
    expect(metres(hubAt(), [-0.3840, 39.4699])).toBeLessThan(1);
    expect(metres(h.sheet.userLocation.coordinates, [-0.3840, 39.4699])).toBeLessThan(1);
    expect(headingUp()).toBe(true);
  }, 15000);

  it('the 10-minute rest ends it, keeps the angle, and the next press locates', async () => {
    await turnedOn();
    h.eases.length = 0; h.locate = null;
    await act0(() => h.trk.onStateChange('resting')); await wait(100);
    expect(headingUp()).toBe(false);
    expect(h.eases).toEqual([]); // no ease: the angle stays
    fireEvent.click(locateButton());
    expect(h.locate).toBeTruthy();
  }, 15000);

  it('opening the Dashboard ends it and stops the tracker', async () => {
    await turnedOn();
    h.tracker.length = 0;
    await act0(() => fireEvent.click(screen.getByText('open-dashboard'))); await wait(100);
    expect(headingUp()).toBe(false);
    fireEvent.click(screen.getByText('exit-dashboard')); await wait(300);
    expect(locateButton().dataset.mode).not.toBe('headingUp');
    expect(h.tracker.at(-1)).toEqual(['stop']);
  }, 15000);

  it('a bus stop chosen during it ends it, and a later walk leaves the stop alone', async () => {
    await turnedOn();
    await act0(() => h.sheet.onSelectFeederStop({ properties: { name: 'Stop', stopCode: '1' }, geometry: { type: 'Point', coordinates: [-0.3800, 39.4700] } }));
    await wait(200);
    expect(headingUp()).toBe(false);
    expect(screen.getByTestId('stop-sheet')).toBeTruthy();
    await walk(-0.3840);
    expect(screen.getByTestId('stop-sheet')).toBeTruthy();
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  }, 15000);

  const press = () => act0(() => fireEvent.click(locateButton()));
  const farFix = () => ({ coordinates: [FINE.coordinates[0] - 0.01, 39.4699], accuracy: 8, updatedAt: Date.now() });

  it('turning on starts the tracker, which the centre pin had stopped', async () => {
    const now = { fetchedAt: Date.now() };
    await start();
    await press();
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, ...now }));
    await fine({ ...FINE, ...now }); await wait(1500);
    h.tracker.length = 0;
    await press(); await compass();
    expect(h.tracker.map((t) => t[0])).toContain('start');
  }, 15000);

  it('a picked bus line ends it and ends following', async () => {
    await turnedOn();
    await act0(() => fireEvent.click(document.querySelector('.ss-search')));
    await act0(() => fireEvent.click(screen.getByText('pick-line'))); await wait(200);
    expect(headingUp()).toBe(false);
    expect(locateButton().dataset.mode).toBeUndefined();
  }, 15000);

  it('an old dot is not "centred": the press locates instead of turning', async () => {
    await start();
    await press();
    await act0(() => h.locate.o.onProgressiveFix(COARSE)); await fine(); await wait(1500); // fixes from 1970
    expect(locateButton().dataset.mode).toBeUndefined();
    h.locate = null;
    await press();
    expect(h.locate).toBeTruthy();
  }, 15000);

  it('a locate after a drag turns the map north up again', async () => {
    await turnedOn();
    await act0(() => m().hand(0.01)); await wait(300);
    h.eases.length = 0;
    await press();
    await act0(() => h.locate.resolve({ ...FINE, fetchedAt: Date.now() })); await wait(1500);
    expect(h.eases.some((e) => e.bearing === 0)).toBe(true);
    expect(m().getBearing()).toBe(0);
  }, 15000);

  it('a Journey screen ends it and turns the map north up', async () => {
    await turnedOn();
    await act0(() => h.sheet.onJourneyOpenChange(true)); await wait(600);
    expect(headingUp()).toBe(false);
    expect(m().getBearing()).toBe(0);
  }, 15000);

  it('without a compass the press locates again', async () => {
    await start();
    await press();
    await act0(() => h.locate.o.onProgressiveFix({ ...COARSE, fetchedAt: Date.now() }));
    await fine({ ...FINE, fetchedAt: Date.now() }); await wait(1500);
    h.locate = null;
    await press(); await wait(1200);
    expect(h.locate).toBeTruthy();
  }, 15000);

  it('turned off after a long walk, the dot is still "centred": it keeps the time of the last fix', async () => {
    await turnedOn();
    const real = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 11 * 60 * 1000);
    try {
      await walk(FINE.coordinates[0] - 0.002);
      await press(); await wait(600);
      expect(headingUp()).toBe(false);
      h.locate = null;
      await press(); await compass(); // "centred": it turns again instead of locating
      expect(h.locate).toBeNull();
      expect(headingUp()).toBe(true);
    } finally { clock.mockRestore(); }
  }, 15000);

  it('a fix from the app itself does not move or turn the map under it', async () => {
    await turnedOn();
    h.eases.length = 0;
    await act0(() => h.auto.onFix({ ...FINE, coordinates: [-0.3850, 39.4699], fetchedAt: Date.now() }, 2));
    await act0(() => h.trk.onFix(farFix())); await wait(800);
    expect(headingUp()).toBe(true);
    expect(h.eases.filter((e) => e.easeId !== 'heading-up'), JSON.stringify(h.eases)).toEqual([]);
  }, 15000);

  it('a mouse wheel ends it', async () => {
    await turnedOn();
    await act0(() => m().emit('wheel', {})); await wait(100);
    expect(headingUp()).toBe(false);
  }, 15000);
});
