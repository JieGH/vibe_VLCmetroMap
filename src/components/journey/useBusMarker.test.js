// @vitest-environment jsdom
// The bus marker at the hook level: a fake map, fake timers, a stubbed GPS fetch and the real route, estimator and layer.
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { useBusMarker } from './useBusMarker';
import { loadBusRoute, pointAt, fixesOnRoute } from '../../services/journeyPlanner/busRoute';
import { getLineGps, clearBusGps } from '../../services/busGps';
import { resetBusMarkerSwitch } from '../../utils/busMarkerSwitch';
import line16 from '../../data/stop-timetables/L16.json';

vi.mock('../../utils/journeyMapLayers', () => ({ ensureJourneyLayers: vi.fn(() => true), fixedObstacles: vi.fn(() => []) }));

const T0 = Date.UTC(2026, 10, 30, 14, 0, 0);
const DAY0 = 600; // service-day minute of T0
const toWall = (min) => T0 + (min - DAY0) * 60000;
const alongOf = (r, lonLat) => fixesOnRoute(r, [{ lonLat, trayecto: 'A - Vinalesa', fixTimeMs: 0 }])[0].along;

const toVinalesa = line16.patterns[1];
const toPoeta = line16.patterns[0];
const legOf = (pattern, from, to, mins, over = {}) => {
  const ids = pattern.s.split(' ');
  const departures = mins.map((m) => ({ atMin: m, line: '16', headsign: pattern.h, live: true, seenMs: Date.now() }));
  return {
    type: 'ride', mode: 'bus', lines: ['16'], headsign: pattern.h, stopIds: ids.slice(ids.indexOf(from), ids.indexOf(to) + 1), from: { id: from }, to: { id: to },
    departMin: mins[0], departLine: '16', departHeadsign: pattern.h, departures, ...over,
  };
};
const walk = { type: 'walk', from: {}, to: {}, minutes: 3 };
const metro = { type: 'ride', mode: 'metro', lines: ['5'], headsign: 'Aeroport', stopIds: ['1', '2'], from: {}, to: {}, departMin: 612, departLine: '5', departHeadsign: 'Aeroport', departures: [{ atMin: 612, line: '5', headsign: 'Aeroport', live: true, seenMs: T0 }] };

const makeMap = () => {
  const sources = new Map();
  const layers = [{ id: 'journey-casing' }];
  const handlers = {};
  const container = document.createElement('div');
  document.body.appendChild(container);
  return {
    sources, layers, handlers, container,
    getContainer: () => container,
    getSource: (id) => sources.get(id),
    addSource: (id, def) => { sources.set(id, { data: def.data, setData(d) { this.data = d; } }); },
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (layer, before) => { const i = before ? layers.findIndex((l) => l.id === before) : -1; layers.splice(i < 0 ? layers.length : i, 0, layer); },
    removeLayer: (id) => { layers.splice(layers.findIndex((l) => l.id === id), 1); },
    removeSource: (id) => sources.delete(id),
    project: ([lng, lat]) => ({ x: (lng + 0.4) * 20000, y: (39.5 - lat) * 40000 }),
    on: (n, f) => { (handlers[n] ??= []).push(f); },
    off: (n, f) => { handlers[n] = (handlers[n] ?? []).filter((h) => h !== f); },
  };
};
const host = (map) => map.container.querySelector('.bus-marker');
const marker = (map) => map.container.querySelector('.bus-marker[role="img"]'); // drawn
const data = (map) => map.sources.get('bus-marker-src')?.data.features ?? [];
const label = (map) => map.container.querySelector('.bus-marker-label')?.textContent ?? '';
const bmLayers = (map) => map.layers.filter((l) => l.id.startsWith('bm-')).length;
const nothingLeft = (map) => host(map) === null && !map.sources.has('bus-marker-src') && bmLayers(map) === 0 && Object.entries(map.handlers).every(([n, f]) => n === 'style.load' ? f.length === 0 : f.length === 0);

let route;
let far; // a route whose boarding stop is 22 min from its start
let active; // the route the stubbed GPS follows
let fetchFn;
let gpsAlong; // where the stubbed GPS says the bus is: a function of the clock, or null for an empty answer
let gpsMode;
const gpsCalls = () => fetchFn.mock.calls.length;
beforeAll(async () => {
  const leg = legOf(toVinalesa, '324', '250', [610]);
  route = await loadBusRoute(leg, { line: '16', headsign: 'Vinalesa', atMin: null });
  const ids = toVinalesa.s.split(' ');
  far = await loadBusRoute({ stopIds: ids.slice(20, 23) }, { line: '16', headsign: 'Vinalesa', atMin: null });
});

beforeEach(() => {
  localStorage.setItem('xarxa_bus_marker', '1');
  resetBusMarkerSwitch();
  clearBusGps();
  document.body.innerHTML = '';
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.setSystemTime(T0);
  gpsMode = 'ok';
  active = route;
  gpsAlong = () => active.boardAlong - (toWall(DAY0 + 8) - Date.now()) / 1000 * 5.7; // the bus is where an 8 min countdown puts it
  fetchFn = vi.fn(async () => {
    if (gpsMode === 'down') throw new Error('offline');
    const features = gpsMode === 'empty' || gpsAlong == null ? [] : [{ type: 'Feature', properties: { gid: 1, linea: '16', trayecto: 'Sant Isidre - Vinalesa', fecha: Date.now() - 15000 + 3600000 }, geometry: { type: 'Point', coordinates: pointAt(active, gpsAlong()) } }];
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ type: 'FeatureCollection', features }) };
  });
});
afterEach(() => { vi.useRealTimers(); localStorage.clear(); resetBusMarkerSwitch(); });

const deps = () => ({ loadBusRoute: vi.fn(async () => route), getLineGps: (line) => getLineGps(line, { fetchFn }) });
// The overlay as JourneyUI passes it: the live Journey with the live rows of the moment.
const overlayOf = (legs, { choiceKey = null, ...over } = {}) => {
  const journey = { id: 'j1', legs };
  return { journey, view: 'detail', step: null, position: null, sheetSize: 'medium', bus: { planned: journey, nowMs: Date.now(), toWall, choiceKey }, ...over };
};
const preview = () => overlayOf([walk, legOf(toVinalesa, '324', '250', [DAY0 + 8])]);
const setup = (initial, d = deps()) => {
  const map = makeMap();
  const mapRef = { current: map };
  const reveal = { current: { busy: false, whenIdle: null } };
  const view = renderHook(({ o, ref }) => useBusMarker(ref, o, reveal, d), { initialProps: { o: initial, ref: mapRef } });
  return { map, mapRef, reveal, d, ...view };
};
const flush = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('Preview', () => {
  it('shows the bus of the first Ride Leg with its source, minutes and text alternative', async () => {
    const { map } = setup(preview());
    await flush();
    expect(marker(map).getAttribute('role')).toBe('img');
    expect(marker(map).getAttribute('aria-label')).toBe('Bus 16 to Vinalesa: Live position · 8 min');
    expect(label(map)).toBe('Bus coming in\n8 minutes');
    expect(map.container.querySelector('.bus-marker-disc').textContent).toBe('16');
    expect(data(map).map((f) => f.properties.s).sort()).toEqual(['case', 'solid']);
    expect(gpsCalls()).toBe(1);
  });

  it('draws nothing before the first GPS answer: an estimate drawn first could be ahead of the bus and block its GPS', async () => {
    let answer;
    const { map } = setup(preview(), { ...deps(), getLineGps: () => new Promise((resolve) => { answer = resolve; }) });
    await flush(2000);
    expect(marker(map)).toBeNull();
    answer([]);
    await flush();
    expect(label(map)).toContain('8 min');
  });

  it('draws the estimate when the GPS server never answers', async () => {
    fetchFn = vi.fn(() => new Promise(() => {}));
    const { map } = setup(preview());
    await flush(4000);
    expect(marker(map)).toBeNull();
    await flush(1000); // the request timed out at 4.5 s
    expect(label(map)).toContain('8 min');
  });

  it('draws after the GPS answer only when the live row names the bus: no row, no GPS', async () => {
    const o = preview();
    o.journey.legs[1].departures[0].live = false;
    const { map } = setup(o);
    await flush();
    expect(label(map)).toBe('Timetable\n8 min'); // hollow
  });

  it('does nothing for Metro, or when only walking is left', async () => {
    for (const legs of [[metro], [walk]]) {
      const { map, unmount } = setup(overlayOf(legs));
      await flush(5000);
      expect(nothingLeft(map)).toBe(true);
      unmount();
    }
    expect(gpsCalls()).toBe(0);
  });
});

describe('the local switch', () => {
  it('off: no route load, no GPS, no DOM, no layers, no timers', async () => {
    localStorage.setItem('xarxa_bus_marker', '0');
    resetBusMarkerSwitch();
    const { map, d } = setup(preview());
    await flush(120000);
    expect(d.loadBusRoute).not.toHaveBeenCalled();
    expect(gpsCalls()).toBe(0);
    expect(nothingLeft(map)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('On trip', () => {
  const trip = (legs, legIndex, kind) => overlayOf(legs, { view: 'trip', step: { legIndex, kind } });

  it('shows at Walk and Board, and the Ride step takes everything away for good', async () => {
    const legs = [walk, legOf(toVinalesa, '324', '250', [DAY0 + 8])];
    const { map, rerender } = setup(trip(legs, 0, 'walk'));
    await flush();
    expect(marker(map)).not.toBeNull();
    rerender({ o: trip(legs, 1, 'board'), ref: { current: map } });
    await flush(2000);
    expect(marker(map)).not.toBeNull();
    const before = gpsCalls();
    rerender({ o: trip(legs, 1, 'ride'), ref: { current: map } });
    expect(nothingLeft(map)).toBe(true); // at once, in the same commit
    expect(vi.getTimerCount()).toBe(0);
    await flush(5 * 60000);
    expect(gpsCalls()).toBe(before); // no GPS request for 5 simulated minutes
    expect(nothingLeft(map)).toBe(true);
  });

  it('a two-bus Journey: first bus, none while riding, second bus, none while riding', async () => {
    const first = legOf(toVinalesa, '324', '250', [DAY0 + 8]);
    const second = legOf(toPoeta, toPoeta.s.split(' ')[8], toPoeta.s.split(' ')[12], [DAY0 + 9]);
    const legs = [walk, first, walk, second, walk];
    const { map, rerender } = setup(trip(legs, 0, 'walk'));
    const at = async (legIndex, kind) => { rerender({ o: trip(legs, legIndex, kind), ref: { current: map } }); await flush(1500); };
    await flush();
    expect(marker(map).getAttribute('aria-label')).toContain('Vinalesa');
    await at(1, 'ride'); expect(nothingLeft(map)).toBe(true);
    await at(2, 'walk');
    expect(marker(map)?.getAttribute('aria-label')).toContain('Poeta Querol');
    await at(3, 'ride'); expect(nothingLeft(map)).toBe(true);
    await at(4, 'walk'); expect(nothingLeft(map)).toBe(true);
  });

  it('a bus then Metro: nothing for the Metro Leg', async () => {
    const legs = [legOf(toVinalesa, '324', '250', [DAY0 + 8]), walk, metro];
    const { map, rerender } = setup(trip(legs, 0, 'board'));
    await flush();
    expect(marker(map)).not.toBeNull();
    rerender({ o: trip(legs, 1, 'walk'), ref: { current: map } });
    expect(nothingLeft(map)).toBe(true);
    rerender({ o: trip(legs, 2, 'board'), ref: { current: map } });
    await flush(5000);
    expect(nothingLeft(map)).toBe(true);
  });

  it('closing the Journey removes everything and stops every request and timer', async () => {
    const { map, rerender } = setup(preview());
    await flush();
    rerender({ o: null, ref: { current: map } });
    expect(nothingLeft(map)).toBe(true);
    const before = gpsCalls();
    await flush(120000);
    expect(gpsCalls()).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('late answers', () => {
  it('a route that arrives after the marker closed draws and starts nothing', async () => {
    let release;
    const d = { loadBusRoute: vi.fn(() => new Promise((r) => { release = r; })), getLineGps: (line) => getLineGps(line, { fetchFn }) };
    const { map, rerender } = setup(preview(), d);
    rerender({ o: null, ref: { current: map } });
    await act(async () => { release(route); await vi.advanceTimersByTimeAsync(10); });
    expect(nothingLeft(map)).toBe(true);
    expect(gpsCalls()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a GPS answer that arrives after the marker closed draws and starts nothing', async () => {
    let release;
    const slow = vi.fn(() => new Promise((r) => { release = r; }));
    const d = { loadBusRoute: vi.fn(async () => route), getLineGps: slow };
    const { map, rerender } = setup(preview(), d);
    await flush();
    expect(slow).toHaveBeenCalledTimes(1);
    rerender({ o: null, ref: { current: map } });
    await act(async () => { release([{ lonLat: pointAt(route, 1500), trayecto: 'A - Vinalesa', fixTimeMs: Date.now() }]); await vi.advanceTimersByTimeAsync(10); });
    expect(nothingLeft(map)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('requests', () => {
  it('a MetroBus target does not poll the fleet layer and takes its fix from the row', async () => {
    const leg = legOf(toVinalesa, '324', '250', [DAY0 + 8], { mode: 'metrobus' });
    leg.departures[0].lonLat = pointAt(route, route.boardAlong - 500); // the row's own GPS, 500 m before the stop
    const { map } = setup(overlayOf([walk, leg]));
    await flush(1000);
    expect(gpsCalls()).toBe(0);
    expect(marker(map)).not.toBeNull();
  });

  it('sends at most 2 GPS requests in any minute, over 5 minutes, and none while the page is hidden', async () => {
    const { map } = setup(preview());
    void map;
    const times = [];
    fetchFn.mockImplementation(async () => { times.push(Date.now()); return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ features: [] }) }; });
    await flush(5 * 60000);
    for (let i = 0; i < times.length; i += 1) expect(times.filter((t) => t >= times[i] && t < times[i] + 60000).length).toBeLessThanOrEqual(2);
    expect(times.length).toBeGreaterThan(3);
    expect(marker(map)).not.toBeNull();
  });

  it('stops everything while the page is hidden, catches up when it returns', async () => {
    const { map } = setup(preview());
    await flush(1000);
    const hide = (v) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
    hide(true);
    const before = gpsCalls();
    expect(vi.getTimerCount()).toBe(0);
    await flush(60000);
    expect(gpsCalls()).toBe(before);
    hide(false);
    await flush(100);
    expect(gpsCalls()).toBe(before + 1);
    expect(marker(map)).not.toBeNull();
    expect(label(map)).toBe('Bus coming in\n7 minutes'); // 61 s on, drawn at once
  });
});

describe('GPS that does not work leaves the times alone', () => {
  const minutes = (map) => label(map).match(/(\d+) min/)[1];
  it.each(['down', 'empty'])('%s: the arrival step of the ladder, the same minutes', async (mode) => {
    const ok = setup(preview());
    await flush();
    const withGps = minutes(ok.map);
    ok.unmount();
    clearBusGps();
    gpsMode = mode;
    const bad = setup(preview());
    await flush();
    expect(label(bad.map)).toMatch(/^Bus coming in\n\d+ minutes$/);
    expect(minutes(bad.map)).toBe(withGps);
  });
});

describe('offline', () => {
  it('for 10 min: last known, then the timetable, then recovery without a jump back', async () => {
    // a bus 14.5 min away, seen once: nothing refreshes after
    active = far;
    gpsAlong = () => far.boardAlong - (toWall(DAY0 + 14.5) - Date.now()) / 1000 * 5.7;
    const ids = toVinalesa.s.split(' ');
    const leg = legOf(toVinalesa, ids[20], ids[22], [DAY0 + 14.5]);
    const timetable = { ...leg, departures: [{ atMin: DAY0 + 14.5, line: '16', headsign: 'Vinalesa', live: false }] };
    const o = () => { const x = overlayOf([walk, leg]); x.bus.planned = { id: 'j1', legs: [walk, timetable] }; return x; };
    const { map, rerender } = setup(o(), { loadBusRoute: vi.fn(async () => far), getLineGps: (line) => getLineGps(line, { fetchFn }) });
    await flush();
    const first = label(map);
    expect(first).toMatch(/^Bus coming in\n\d+ minutes$/);
    gpsMode = 'down';
    const seen = [];
    const alongs = [];
    for (let s = 0; s < 11 * 60; s += 30) {
      await flush(30000);
      rerender({ o: o(), ref: { current: map } });
      await flush(5);
      seen.push(label(map).split('\n')[0]);
      const solid = data(map).find((f) => ['solid', 'dash', 'dot'].includes(f.properties.s));
      if (solid) alongs.push(alongOf(far, solid.geometry.coordinates[0]));
    }
    expect(seen.some((l) => l.startsWith('Last known'))).toBe(true);
    expect(seen.some((l) => l === 'Timetable')).toBe(true);
    expect(seen.indexOf('Timetable')).toBeGreaterThan(seen.findIndex((l) => l.startsWith('Last known')));
    // the line starts from the dot: its start only ever moves toward the stop
    alongs.forEach((x, i) => { if (i) expect(x).toBeGreaterThanOrEqual(alongs[i - 1] - 1e-9); });
    // recovery: the feeds come back, a fresh row and a fix
    gpsMode = 'ok';
    const before = alongs.at(-1);
    leg.departures[0].seenMs = Date.now();
    rerender({ o: o(), ref: { current: map } });
    await flush(31000);
    const solid = data(map).find((f) => ['solid', 'dash', 'dot'].includes(f.properties.s));
    expect(solid).toBeDefined();
    expect(alongOf(far, solid.geometry.coordinates[0])).toBeGreaterThanOrEqual(before - 1);
  });
});

describe('the departure', () => {
  it('another chosen departure moves the marker to that bus, on the same layers', async () => {
    const leg = legOf(toVinalesa, '324', '250', [DAY0 + 9, DAY0 + 4]);
    const { map, rerender } = setup(overlayOf([walk, leg]));
    await flush();
    expect(label(map)).toContain('9 min');
    const chosen = { ...leg, departMin: DAY0 + 4 };
    rerender({ o: overlayOf([walk, chosen], { choiceKey: 'j1|604|16|Vinalesa' }), ref: { current: map } });
    await flush(1500);
    expect(label(map)).toContain('4 min');
  });
});

describe('theme and the map', () => {
  it('draws again with the new colours after a style swap', async () => {
    document.documentElement.setAttribute('data-theme', 'light');
    const { map } = setup(preview());
    await flush();
    expect(data(map).find((f) => f.properties.s === 'solid').properties.col).toBe('#8E1B3A');
    document.documentElement.setAttribute('data-theme', 'dark');
    map.sources.clear(); map.layers.length = 0; map.layers.push({ id: 'journey-casing' });
    act(() => map.handlers['style.load'].forEach((f) => f()));
    await flush(5);
    expect(data(map).find((f) => f.properties.s === 'solid').properties.col).toBe('#E8708C');
    document.documentElement.removeAttribute('data-theme');
  });

  it('survives a map that is not there at the first render', async () => {
    const map = makeMap();
    const mapRef = { current: null };
    const reveal = { current: { busy: false, whenIdle: null } };
    const { rerender } = renderHook(({ o }) => useBusMarker(mapRef, o, reveal, deps()), { initialProps: { o: preview() } });
    await flush();
    expect(marker(map)).toBeNull();
    mapRef.current = map;
    rerender({ o: preview() });
    await flush();
    expect(marker(map)).not.toBeNull();
  });

  it('draws nothing while the Route reveal owns the layers, then draws', async () => {
    const reveal = { current: { busy: true, whenIdle: null } };
    const map = makeMap();
    renderHook(() => useBusMarker({ current: map }, preview(), reveal, deps()));
    await flush(3000);
    expect(data(map)).toEqual([]);
    reveal.current.busy = false;
    act(() => reveal.current.whenIdle()); // the reveal says it is over: the marker draws at once
    expect(data(map).length).toBeGreaterThan(0);
  });
});

describe('a hand-over and a failing route load', () => {
  const board = { view: 'trip', step: { legIndex: 1, kind: 'board' } };
  const dep = (m, seenMs = Date.now()) => ({ atMin: m, line: '16', headsign: 'Vinalesa', live: true, seenMs });
  const legWith = (departures) => ({ ...legOf(toVinalesa, '324', '250', [DAY0 + 8]), departures, departMin: departures[0].atMin });

  it('a hand-over to the next departure starts a run of its own, without an extra GPS request', async () => {
    const d = deps();
    const { map, rerender } = setup(overlayOf([walk, legWith([dep(DAY0 + 1), dep(DAY0 + 9)])], board), d);
    await flush();
    expect(d.loadBusRoute).toHaveBeenCalledTimes(1);
    await flush(85000); // the first bus is 20 s past due
    const requests = gpsCalls();
    rerender({ o: overlayOf([walk, legWith([dep(DAY0 + 9)])], board), ref: { current: map } });
    await flush(1500);
    expect(d.loadBusRoute).toHaveBeenCalledTimes(2);
    expect(gpsCalls()).toBe(requests); // busGps answers from its 30 s memory
    expect(label(map)).toContain('8 min'); // 9 min after the plan, 85 s on
  });

  it('a bus that is over with nothing after it draws nothing and does not come back as the timetable', async () => {
    const timetable = { atMin: DAY0 + 1, line: '16', headsign: 'Vinalesa', live: false };
    const o = (rows) => overlayOf([walk, legWith(rows)], board);
    const { map, rerender } = setup(o([dep(DAY0 + 1)]));
    await flush();
    expect(marker(map)).not.toBeNull();
    await flush(85000);
    rerender({ o: o([timetable]), ref: { current: map } });
    expect(nothingLeft(map)).toBe(true);
    await flush(60000);
    rerender({ o: o([timetable]), ref: { current: map } });
    await flush(1500);
    expect(nothingLeft(map)).toBe(true);
    rerender({ o: o([dep(DAY0 + 9)]), ref: { current: map } }); // a later departure can take over
    await flush(1500);
    expect(marker(map)).not.toBeNull();
  });

  it('an empty answer in Preview keeps counting the last target instead of dropping to the timetable', async () => {
    const { map, rerender } = setup(overlayOf([walk, legWith([dep(DAY0 + 8)])]));
    await flush();
    await flush(120000);
    rerender({ o: overlayOf([walk, legWith([{ atMin: DAY0 + 8, line: '16', headsign: 'Vinalesa', live: false }])]), ref: { current: map } });
    await flush(1500);
    expect(label(map)).toMatch(/^Last known/);
  });

  it('retries a route load that failed, every 30 s, while the marker is wanted', async () => {
    let calls = 0;
    const d = { loadBusRoute: vi.fn(async () => { calls += 1; if (calls < 3) throw new Error('chunk failed'); return route; }), getLineGps: (line) => getLineGps(line, { fetchFn }) };
    const { map } = setup(preview(), d);
    await flush(100);
    expect(marker(map)).toBeNull();
    await flush(30000);
    expect(d.loadBusRoute).toHaveBeenCalledTimes(2);
    await flush(30000);
    expect(d.loadBusRoute).toHaveBeenCalledTimes(3);
    await flush(100);
    expect(marker(map)).not.toBeNull();
    await flush(60000);
    expect(d.loadBusRoute).toHaveBeenCalledTimes(3); // loaded: no more
  });

  it('a route that fits no street is not retried', async () => {
    const d = { loadBusRoute: vi.fn(async () => null), getLineGps: (line) => getLineGps(line, { fetchFn }) };
    setup(preview(), d);
    await flush(120000);
    expect(d.loadBusRoute).toHaveBeenCalledTimes(1);
    expect(gpsCalls()).toBe(0);
  });
});
