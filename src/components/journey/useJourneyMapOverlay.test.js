// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { useJourneyMapOverlay } from './useJourneyMapOverlay';
import { fitJourneyFrame, createJourneyMarkers, setJourneyData, setNetworkHidden, frameInPaddedView } from '../../utils/journeyMapLayers';
import { createRouteReveal } from '../../utils/routeReveal/routeReveal';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { loadBusRoute } from '../../services/journeyPlanner/busRoute';
import { clearBusGps } from '../../services/busGps';
import { resetBusMarkerSwitch } from '../../utils/busMarkerSwitch';
import line16 from '../../data/stop-timetables/L16.json';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../utils/journeyMapLayers', () => ({
  setJourneyData: vi.fn(), setNetworkHidden: vi.fn(), createJourneyMarkers: vi.fn(() => ({ place: vi.fn(), remove: vi.fn() })),
  fixedObstacles: vi.fn(() => []), frameInPaddedView: vi.fn(() => false), JOURNEY_SOURCE: 'journey-overlay-src', frameInView: vi.fn(() => true), syncLiveFix: vi.fn(() => null), fitJourneyFrame: vi.fn(), removeJourneyOverlay: vi.fn(),
}));
const h = vi.hoisted(() => ({ routes: new Map(), shapes: null }));
// The bus marker's route: the real one, loaded once while time is real, so fake timers see it at once (a dynamic import is real I/O).
const bus = vi.hoisted(() => ({ route: null }));
vi.mock('../../services/journeyPlanner/busRoute', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, loadBusRoute: async (...a) => bus.route ?? real.loadBusRoute(...a) };
});
vi.mock('../../services/journeyPlanner/journeyOverlay', () => ({
  buildJourneyOverlay: vi.fn(({ journey: j, view }, shapes) => ({
    tag: view, frame: [[0, 0]], stops: [], badges: [], names: [], dest: { coord: [0, 0], name: 'D' }, dots: [],
    lines: j.legs.map((_, i) => ({ coords: shapes.get(i) ?? [[i, 0], [i + 1, 0]], color: '#0f0' })),
  })),
}));
// The routes hook: its shape promises come from the test (one per Leg), its state map from h.routes.
const jobs = { current: [] };
vi.mock('./useJourneyRoutes', () => ({
  useJourneyRoutes: (j, _, step) => { h.step = step; if (j && jobs.current.journey !== j) { jobs.current = h.shapes ? h.shapes(j) : j.legs.map(() => Promise.resolve(null)); jobs.current.journey = j; } return { routes: h.routes, shapeJobs: jobs }; },
}));
vi.mock('../../utils/routeReveal/routeReveal', () => ({ createRouteReveal: vi.fn() }));

const journey = SAMPLE_JOURNEY_PLAN.journeys[0];
const trip = (legIndex) => ({ journey, view: 'trip', step: { legIndex, kind: 'walk' }, position: null });

const makeMap = () => {
  const handlers = {};
  return {
    handlers,
    moving: false,
    isMoving() { return this.moving; },
    on: (n, f) => { (handlers[n] ??= []).push(f); },
    off: (n, f) => { handlers[n] = (handlers[n] ?? []).filter((h) => h !== f); },
    once: (n, f) => { (handlers[n] ??= []).push(f); },
    getSource: () => ({}),
  };
};
const hand = (map) => { map.handlers.movestart.forEach((f) => f({ originalEvent: {} })); map.handlers.moveend.forEach((f) => f({})); };

describe('On trip follow', () => {
  beforeEach(() => { vi.useFakeTimers(); fitJourneyFrame.mockClear(); });

  it('a hand gesture pauses re-framing on step change; recenter resumes it', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o, tick }) => useJourneyMapOverlay(mapRef, o, tick), { initialProps: { o: trip(0), tick: 0 } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);

    act(() => hand(map));
    rerender({ o: trip(1), tick: 0 });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1); // step changed, still paused

    rerender({ o: trip(1), tick: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    rerender({ o: trip(2), tick: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(3); // following again
  });

  it('turning the phone (a map resize) frames the journey again once the panel has settled, unless a hand gesture paused it (#385)', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { unmount } = renderHook(() => useJourneyMapOverlay(mapRef, trip(0), 0));
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    act(() => { window.innerHeight -= 200; map.handlers.resize.forEach((f) => f()); vi.advanceTimersByTime(400); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1); // only lower: a keyboard or a browser bar, not a turn
    window.innerWidth += 100;
    act(() => { map.handlers.resize.forEach((f) => f()); map.handlers.resize.forEach((f) => f()); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1); // not before the panel has its new place
    act(() => { vi.advanceTimersByTime(400); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2); // one fit for the burst
    act(() => hand(map));
    window.innerWidth += 100;
    act(() => { map.handlers.resize.forEach((f) => f()); vi.advanceTimersByTime(400); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    unmount();
    expect(map.handlers.resize).toEqual([]);
  });

  it('the bus field of the overlay changes every tick without rebuilding the layers or refitting the camera (#192)', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const at = (nowMin) => ({ ...trip(0), bus: { planned: journey, nowMin, toWall: (m) => m * 60000 } });
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o, 0), { initialProps: { o: at(600) } });
    const builds = buildJourneyOverlay.mock.calls.length;
    const fits = fitJourneyFrame.mock.calls.length;
    rerender({ o: { ...at(600.2), journey: { ...journey } } });
    rerender({ o: { ...at(600.4), journey: { ...journey } } });
    expect(buildJourneyOverlay.mock.calls.length).toBe(builds);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits);
  });

  it('recenter frames the current position, and a live fix alone neither rebuilds nor refits', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const at = (position) => ({ ...trip(0), position });
    const { rerender } = renderHook(({ o, tick }) => useJourneyMapOverlay(mapRef, o, tick), { initialProps: { o: at([1, 1]), tick: 0 } });
    const builds = buildJourneyOverlay.mock.calls.length;
    const fits = fitJourneyFrame.mock.calls.length;
    rerender({ o: at([2, 2]), tick: 0 });
    expect(buildJourneyOverlay.mock.calls.length).toBe(builds);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits);
    rerender({ o: at([3, 3]), tick: 1 });
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1);
    expect(buildJourneyOverlay.mock.lastCall[0].position).toEqual([3, 3]);
  });

  it('places the markers on creation, zoomend, moveend and a sheet size change, never on a live fix, and cleans up', () => {
    const map = makeMap();
    createJourneyMarkers.mockClear();
    const at = (position, sheetSize) => ({ ...trip(1), position, sheetSize });
    const mapRef = { current: map };
    const { rerender, unmount } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: at([1, 1], 'medium') } });
    const first = createJourneyMarkers.mock.results[0].value;
    expect(first.place).toHaveBeenCalledTimes(1);
    expect(first.place).toHaveBeenLastCalledWith({ view: 'trip', step: { legIndex: 1, kind: 'walk' }, sheetSize: 'medium' });
    act(() => { map.handlers.zoomend.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    expect(first.place).toHaveBeenCalledTimes(3);
    rerender({ o: at([2, 2], 'medium') }); // a live fix
    expect(first.place).toHaveBeenCalledTimes(3);
    expect(createJourneyMarkers).toHaveBeenCalledTimes(1);
    rerender({ o: at([2, 2], 'large') }); // sheet size: markers are made again and placed
    expect(first.remove).toHaveBeenCalled();
    expect(createJourneyMarkers).toHaveBeenCalledTimes(2);
    expect(createJourneyMarkers.mock.results[1].value.place).toHaveBeenLastCalledWith(expect.objectContaining({ sheetSize: 'large' }));
    unmount();
    expect(createJourneyMarkers.mock.results[1].value.remove).toHaveBeenCalled();
    expect(map.handlers.zoomend).toEqual([]);
    expect(map.handlers.moveend.some((f) => f.name === 'place')).toBe(false);
  });

  it('tells the routes hook that the trip is past its walks once arrived, unlike on the detail', () => {
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay({ current: makeMap() }, o), { initialProps: { o: { ...trip(0), view: 'detail', step: null } } });
    expect(h.step).toBeNull();
    rerender({ o: { ...trip(0), step: null } });
    expect(h.step).not.toBeNull();
    expect(h.step.legIndex).not.toBe(0);
  });

  it('programmatic camera moves do not pause', () => {
    const map = makeMap();
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay({ current: map }, o), { initialProps: { o: trip(0) } });
    act(() => { map.handlers.movestart.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    rerender({ o: trip(1) });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
  });

  it('refits with the new sheet size when the user changes it', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: { ...trip(0), sheetSize: 'large' } } });
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(map, expect.anything(), { view: 'trip', sheetSize: 'large' });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(map, expect.anything(), { view: 'trip', sheetSize: 'min' });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2); // same size: no refit
  });

  it('a size change while paused does not refit', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: trip(0) } });
    act(() => hand(map));
    act(() => { vi.advanceTimersByTime(1000); });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
  });
});

// ---- route reveal wiring: real flow, fake canvas reveal ----
describe('route reveal', () => {
  const mkMap = makeMap;
  let reveal; let handover; let finishReveal;
  const det = (extra = {}) => ({ journey, view: 'detail', step: null, position: null, ...extra });
  const flush = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
  const play = async () => { await flush(210); finishReveal(); await flush(10); }; // zoom, shapes, reveal, handover
  const mount = (o = det(), map = mkMap()) => { const ref = { current: map }; const r = renderHook(({ ov }) => useJourneyMapOverlay(ref, ov), { initialProps: { ov: o } }); return { map, ...r }; };
  let camTimers = []; // the fake camera's own end-of-move timers, not the code's
  afterEach(() => { fitJourneyFrame.mockReset(); vi.restoreAllMocks(); });
  const layerTags = () => setJourneyData.mock.calls.map((c) => c[1].tag);
  beforeEach(() => {
    vi.useFakeTimers();
    [fitJourneyFrame, setJourneyData, setNetworkHidden, createJourneyMarkers].forEach((f) => f.mockClear());
    createJourneyMarkers.mockImplementation(() => ({ place: vi.fn(), remove: vi.fn() }));
    h.routes = new Map(); h.shapes = null; jobs.current = []; camTimers = [];
    fitJourneyFrame.mockImplementation((m, _f, o = {}) => { m.moving = true; camTimers.push(setTimeout(() => { m.moving = false; (m.handlers.moveend ?? []).forEach((f) => f({})); }, o.duration ?? 400)); });
    delete globalThis.matchMedia;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({}); // the fake reveal needs a 2D context to exist
    createRouteReveal.mockImplementation((_m, o) => {
      handover = o.onHandover;
      reveal = {
        preview: vi.fn(), cancel: vi.fn(), destroy: vi.fn(),
        start: vi.fn(() => new Promise((res) => { finishReveal = () => { handover(); res('done'); }; })),
        crossfade: vi.fn(async (_old, commit) => { commit(); }),
      };
      return reveal;
    });
  });

  it('draws nothing straight before the reveal, hides the network at once, and draws once at the handover', async () => {
    mount();
    expect(setNetworkHidden).toHaveBeenCalledWith(expect.anything(), true);
    expect(setJourneyData).not.toHaveBeenCalled();
    await flush(210);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    expect(setJourneyData).not.toHaveBeenCalled(); // the canvas shows the route, the layers wait for the handover
    finishReveal(); await flush(10);
    expect(layerTags()).toEqual(['detail']);
  });

  it('the first detail fit is the reveal\'s: 200 ms, once; the routes refit waits for the reveal', async () => {
    const { map } = mount();
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(map, expect.anything(), expect.objectContaining({ view: 'detail', duration: 200 }));
    h.routes = new Map([[0, [[0, 0], [1, 1]]]]);
    const frameInPaddedView = (await import('../../utils/journeyMapLayers')).frameInPaddedView; frameInPaddedView.mockReturnValue(false);
    await flush(10);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    frameInPaddedView.mockReturnValue(false);
  });

  it('a sheet resize and a late shape mid-reveal neither restart nor redraw it; markers follow; the resize still refits', async () => {
    const { rerender } = mount();
    await flush(210);
    h.routes = new Map([[1, [[0, 0], [0.5, 1], [1, 0]]]]);
    rerender({ ov: det({ sheetSize: 'large' }) });
    await flush(20);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    expect(reveal.cancel).toHaveBeenCalledTimes(1); // the close() before the first open
    expect(setJourneyData).not.toHaveBeenCalled();
    expect(createJourneyMarkers).toHaveBeenCalledTimes(2);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(fitJourneyFrame.mock.lastCall[2]).toEqual({ view: 'detail', sheetSize: 'large' });
  });

  it('plays once: a new journey object with the same id and a moving fix never replay; another destination does', async () => {
    const { rerender } = mount();
    await play();
    expect(layerTags()).toEqual(['detail']);
    rerender({ ov: det({ position: [1, 1] }) });
    rerender({ ov: det({ position: [2, 2], journey: { ...journey } }) });
    await flush(1000);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    const far = { ...journey, legs: journey.legs.map((l, i, a) => (i === a.length - 1 ? { ...l, to: { ...l.to, coordinates: [9, 9] } } : l)) };
    rerender({ ov: det({ journey: far }) });
    await flush(210);
    expect(reveal.start).toHaveBeenCalledTimes(2);
  });

  it('a live update after the handover draws without replay', async () => {
    const { rerender } = mount();
    await play();
    rerender({ ov: det({ journey: { ...journey, legs: journey.legs.map((l) => ({ ...l, lines: ['9'] })) } }) });
    await flush(10);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    expect(layerTags()).toEqual(['detail', 'detail']);
  });

  it('a re-routed walk and a late leg cross-fade after the handover and never snap', async () => {
    const { rerender } = mount();
    await play();
    const n = setJourneyData.mock.calls.length;
    h.routes = new Map([[0, [[0, 0], [0.3, 0.7], [1, 0]]]]);
    rerender({ ov: det() });
    await flush(10);
    expect(reveal.crossfade).toHaveBeenCalledTimes(1);
    expect(setJourneyData.mock.calls.length).toBe(n + 1); // the commit inside the cross-fade, not a second draw
    expect(setJourneyData.mock.lastCall[1].lines[0].coords).toHaveLength(3);
  });

  it('shapes that never come do not delay the reveal beyond the zoom; shapes resolved by the routes hook are used (one fetch)', async () => {
    h.shapes = (j) => j.legs.map((_, i) => Promise.resolve(i === 0 ? [[0, 0], [0.5, 1], [1, 0]] : null));
    mount();
    await flush(205);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    const lines = reveal.start.mock.calls[0][0].lines;
    expect(lines[0].coords).toHaveLength(3);
    expect(lines[1].coords).toHaveLength(2);
  });

  it('style.load during the reveal draws nothing; after the handover it restores what the flow drew', async () => {
    const { map } = mount();
    await flush(210);
    act(() => map.handlers['style.load'].forEach((f) => f()));
    expect(setJourneyData).not.toHaveBeenCalled();
    expect(setNetworkHidden).toHaveBeenLastCalledWith(map, true);
    finishReveal(); await flush(10);
    setJourneyData.mockClear();
    act(() => map.handlers['style.load'].forEach((f) => f()));
    expect(layerTags()).toEqual(['detail']);
  });

  it('detail to On trip during the reveal ends it, draws the trip layers, and a late handover cannot overwrite them; back to detail does not replay', async () => {
    const { rerender } = mount();
    await flush(210);
    rerender({ ov: trip(0) });
    await flush(10);
    expect(layerTags()).toEqual(['trip']);
    expect(reveal.cancel).toHaveBeenCalledTimes(2);
    finishReveal(); await flush(10);
    expect(layerTags()).toEqual(['trip']);
    rerender({ ov: det() });
    await flush(1000);
    expect(reveal.start).toHaveBeenCalledTimes(1);
    expect(layerTags()).toEqual(['trip', 'detail']); // drawn directly
  });

  it('switching to another option cancels the running reveal and plays the new one', async () => {
    const { rerender } = mount();
    await flush(210);
    const other = { ...journey, id: 'other' };
    rerender({ ov: det({ journey: other }) });
    await flush(210);
    expect(reveal.start).toHaveBeenCalledTimes(2);
  });

  it('a recenter tap during the zoom is honoured', async () => {
    const map = mkMap();
    const ref = { current: map };
    const { rerender } = renderHook(({ o, tick }) => useJourneyMapOverlay(ref, o, tick), { initialProps: { o: det(), tick: 0 } });
    await flush(50);
    rerender({ o: det(), tick: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
  });

  it('the flow\'s own camera move is not a hand gesture: On trip still follows afterwards', async () => {
    const { map, rerender } = mount();
    await flush(50);
    act(() => { map.handlers.movestart.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    await flush(200);
    rerender({ ov: trip(0) });
    expect(fitJourneyFrame.mock.lastCall[2]).toEqual(expect.objectContaining({ view: 'trip' }));
  });

  it('unmount while zooming, revealing or after the handover leaves no listener, timer or reveal behind', async () => {
    for (const wait of [50, 200, 400]) {
      const { map, unmount } = mount();
      await flush(wait);
      if (wait === 400) { finishReveal(); await flush(5); }
      camTimers.forEach(clearTimeout);
      unmount();
      expect(reveal.destroy).toHaveBeenCalled();
      ['moveend', 'movestart', 'style.load', 'zoomend', 'sourcedata', 'render'].forEach((n) => expect(map.handlers[n] ?? []).toEqual([]));
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('a null map draws nothing and opens nothing; a rebuilt map gets its own flow', async () => {
    const ref = { current: null };
    const { rerender } = renderHook(({ ov }) => useJourneyMapOverlay(ref, ov), { initialProps: { ov: det() } });
    await flush(200);
    expect(createRouteReveal).not.toHaveBeenCalled();
    ref.current = mkMap();
    rerender({ ov: det({ journey: { ...journey, id: 'x' } }) });
    await flush(210);
    expect(createRouteReveal.mock.calls[0][0]).toBe(ref.current);
    const second = mkMap(); ref.current = second;
    rerender({ ov: det({ journey: { ...journey, id: 'y' } }) });
    await flush(210);
    expect(createRouteReveal.mock.calls.at(-1)[0]).toBe(second);
    expect(reveal.start).toHaveBeenCalled();
  });

  it('reduced motion draws the layers at once, with no reveal and the normal fit', async () => {
    globalThis.matchMedia = () => ({ matches: true });
    mount();
    expect(layerTags()).toEqual(['detail']);
    expect(createRouteReveal).not.toHaveBeenCalled();
    expect(fitJourneyFrame.mock.lastCall[2]).toEqual({ view: 'detail', sheetSize: 'medium' });
  });

  it('a reveal that cannot be created or breaks falls back to today\'s drawing', async () => {
    createRouteReveal.mockImplementation(() => { throw new Error('no canvas'); });
    mount();
    expect(layerTags()).toEqual(['detail']);
    createRouteReveal.mockImplementation(() => ({ preview() { throw new Error('x'); }, start: () => Promise.reject(new Error('x')), cancel() {}, destroy() {}, crossfade: async (_o, c) => c() }));
    setJourneyData.mockClear();
    mount(det({ journey: { ...journey, id: 'again' } }));
    await flush(2000);
    expect(layerTags()).toEqual(['detail']);
  });

  it('a throwing planner build never leaves the map without a route', async () => {
    const { buildJourneyOverlay } = await import('../../services/journeyPlanner/journeyOverlay');
    const real = buildJourneyOverlay.getMockImplementation();
    let calls = 0;
    buildJourneyOverlay.mockImplementation((...a) => { if (++calls === 2) throw new Error('boom'); return real(...a); }); // the flow's first build, not the hook's
    mount();
    await flush(2000);
    expect(layerTags()).toEqual(['detail']);
    buildJourneyOverlay.mockImplementation(real);
  });
});

// ---- the bus marker through the real reveal and overlay hooks (#192) ----
describe('the bus marker and the route reveal', () => {
  const flush = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
  let finishReveal;
  const pattern = line16.patterns[1];
  const ids = pattern.s.split(' ');
  const place = (id) => ({ id, coordinates: [-0.37, 39.47] });
  const busMap = () => {
    const map = makeMap();
    const sources = new Map();
    const layers = [{ id: 'journey-casing' }];
    const container = document.createElement('div');
    document.body.appendChild(container);
    return Object.assign(map, {
      sources, container,
      getContainer: () => container,
      getSource: (id) => sources.get(id),
      addSource: (id, def) => { sources.set(id, { data: def.data, setData(d) { this.data = d; } }); },
      getLayer: (id) => layers.find((l) => l.id === id),
      addLayer: (layer, before) => { layers.splice(before ? layers.findIndex((l) => l.id === before) : layers.length, 0, layer); },
      removeLayer: (id) => { layers.splice(layers.findIndex((l) => l.id === id), 1); },
      removeSource: (id) => sources.delete(id),
      project: ([lng, lat]) => ({ x: (lng + 0.4) * 20000, y: (39.5 - lat) * 40000 }),
    });
  };
  const drawn = (map) => (map.sources.get('bus-marker-src')?.data.features.length ?? 0) > 0;

  beforeAll(async () => { bus.route = await loadBusRoute({ stopIds: ids.slice(10, 12) }, { line: '16', headsign: 'Vinalesa', atMin: null }); }); // loaded while time is real
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    localStorage.setItem('xarxa_bus_marker', '1'); resetBusMarkerSwitch(); clearBusGps();
    [fitJourneyFrame, setJourneyData, setNetworkHidden, createJourneyMarkers].forEach((f) => f.mockClear());
    createJourneyMarkers.mockImplementation(() => ({ place: vi.fn(), remove: vi.fn() }));
    h.routes = new Map(); h.shapes = null; jobs.current = [];
    fitJourneyFrame.mockImplementation((m) => { m.moving = false; });
    delete globalThis.matchMedia;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => '{"type":"FeatureCollection","features":[]}' })));
    createRouteReveal.mockImplementation((_m, o) => ({
      preview: vi.fn(), cancel: vi.fn(), destroy: vi.fn(), crossfade: vi.fn(async (_old, commit) => { commit(); }),
      start: vi.fn(() => new Promise((res) => { finishReveal = () => { o.onHandover(); res('done'); }; })),
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); resetBusMarkerSwitch(); });

  const overlay = () => {
    const base = Date.now();
    const leg = {
      type: 'ride', mode: 'bus', lines: ['16'], headsign: 'Vinalesa', stopIds: ids.slice(10, 12), from: place('324'), to: place('250'),
      departMin: 608, departLine: '16', departHeadsign: 'Vinalesa', departures: [{ atMin: 608, line: '16', headsign: 'Vinalesa', live: true, seenMs: base, targetMs: base + 480000 }],
    };
    const j = { id: 'jb', legs: [{ type: 'walk', from: place('o'), to: place('324'), minutes: 3 }, leg] };
    return { journey: j, view: 'detail', step: null, position: null, bus: { planned: j, nowMs: base, toWall: (m) => base + (m - 600) * 60000, choiceKey: null } };
  };

  it('draws nothing while the reveal runs, and the moment it ends, not a tick later', async () => {
    const map = busMap();
    const ref = { current: map };
    const { rerender } = renderHook(({ ov }) => useJourneyMapOverlay(ref, ov), { initialProps: { ov: overlay() } });
    await flush(210);
    expect(createRouteReveal).toHaveBeenCalled();
    await flush(5000); // the route is loaded, the GPS answered, the clock ticked: still the reveal's picture only
    expect(drawn(map)).toBe(false);
    rerender({ ov: { ...overlay(), journey: { ...overlay().journey } } });
    expect(drawn(map)).toBe(false);
    act(() => { finishReveal(); });
    await flush(1); // the handover and the promise behind it, no timer
    expect(drawn(map)).toBe(true);
  });
});

// ---- the camera on trip Walk and Board takes the bus in (#192) ----
describe('the camera and the bus marker', () => {
  const flush = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
  const pattern = line16.patterns[1];
  const ids = pattern.s.split(' ');
  const place = (id) => ({ id, coordinates: [-0.37, 39.47] });
  const busMap = () => {
    const map = makeMap();
    const sources = new Map();
    const layers = [{ id: 'journey-casing' }];
    const container = document.createElement('div');
    document.body.appendChild(container);
    return Object.assign(map, {
      sources, container, getContainer: () => container, getSource: (id) => sources.get(id),
      addSource: (id, def) => { sources.set(id, { data: def.data, setData(d) { this.data = d; } }); },
      getLayer: (id) => layers.find((l) => l.id === id),
      addLayer: (layer, before) => { layers.splice(before ? layers.findIndex((l) => l.id === before) : layers.length, 0, layer); },
      removeLayer: (id) => { layers.splice(layers.findIndex((l) => l.id === id), 1); }, removeSource: (id) => sources.delete(id),
      project: ([lng, lat]) => ({ x: (lng + 0.4) * 20000, y: (39.5 - lat) * 40000 }),
    });
  };
  beforeAll(async () => { bus.route = await loadBusRoute({ stopIds: ids.slice(10, 12) }, { line: '16', headsign: 'Vinalesa', atMin: null }); });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    localStorage.setItem('xarxa_bus_marker', '1'); resetBusMarkerSwitch(); clearBusGps();
    [fitJourneyFrame, setJourneyData, setNetworkHidden, createJourneyMarkers, frameInPaddedView].forEach((f) => f.mockClear());
    frameInPaddedView.mockReturnValue(false);
    createJourneyMarkers.mockImplementation(() => ({ place: vi.fn(), remove: vi.fn() }));
    h.routes = new Map(); h.shapes = null; jobs.current = [];
    delete globalThis.matchMedia;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => '{"type":"FeatureCollection","features":[]}' })));
  });
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); resetBusMarkerSwitch(); });

  // a bus 4 min out (a dot, no GPS needed), or 12 min out (a stretch)
  const overlay = (kind = 'walk', { min = 4, extra = {}, base = Date.now() } = {}) => {
    const leg = {
      type: 'ride', mode: 'bus', lines: ['16'], headsign: 'Vinalesa', stopIds: ids.slice(10, 12), from: place('324'), to: place('250'),
      departMin: 600 + min, departLine: '16', departHeadsign: 'Vinalesa',
      departures: [{ atMin: 600 + min, line: '16', headsign: 'Vinalesa', live: true, seenMs: base, targetMs: base + min * 60000 }],
    };
    const j = { id: 'jb', legs: [{ type: 'walk', from: place('o'), to: place('324'), minutes: 3 }, leg] };
    return { journey: j, view: 'trip', step: kind === 'ride' ? { legIndex: 1, kind } : { legIndex: kind === 'walk' ? 0 : 1, kind }, position: null, bus: { planned: j, nowMs: base, toWall: (m) => base + (m - 600) * 60000, choiceKey: null }, ...extra };
  };
  const mount = (o, tick = 0) => {
    const map = busMap();
    const ref = { current: map };
    const r = renderHook(({ ov, t }) => useJourneyMapOverlay(ref, ov, t), { initialProps: { ov: o, t: tick } });
    return { map, ...r };
  };
  const hand = (map) => { map.handlers.movestart.forEach((f) => f({ originalEvent: {} })); map.handlers.moveend.forEach((f) => f({})); };
  const lastFrame = () => fitJourneyFrame.mock.calls.at(-1)[1];

  it('one extra fit when the dot first appears on Walk, with the approach in the frame', async () => {
    mount(overlay('walk'));
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    expect(lastFrame()).toEqual([[0, 0]]); // the step's own frame, the bus not there yet
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(lastFrame().length).toBeGreaterThan(5); // the approach: a curve is in the frame, point by point
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ view: 'trip' }));
  });

  it('never again on later ticks, GPS answers, or when the dot goes and comes back', async () => {
    const { map, rerender } = mount(overlay('walk'));
    await flush(1500);
    const fits = fitJourneyFrame.mock.calls.length;
    await flush(120000); // GPS polls, source changes
    expect(fitJourneyFrame.mock.calls.length).toBe(fits);
    rerender({ ov: overlay('walk', { min: 6 }), t: 0 }); // a stretch, the same bus 2 min later (under the 3 min lock): the dot goes away
    await flush(1500);
    rerender({ ov: overlay('walk', { min: 4 }), t: 0 });
    await flush(1500);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits);
    void map;
  });

  it('every Walk and Board fit includes the dot: the step change, the recenter button', async () => {
    const { map, rerender } = mount(overlay('walk'));
    await flush(1500);
    const fits = fitJourneyFrame.mock.calls.length;
    rerender({ ov: overlay('board'), t: 0 });
    await flush(10);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1);
    expect(lastFrame().length).toBeGreaterThan(5);
    rerender({ ov: overlay('board'), t: 1 }); // locate
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 2);
    expect(lastFrame().length).toBeGreaterThan(5);
    void map;
  });

  it('is skipped when the whole frame is already in view above the sheet', async () => {
    frameInPaddedView.mockReturnValue(true);
    mount(overlay('walk'));
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    expect(frameInPaddedView).toHaveBeenCalled();
  });

  it('after a hand gesture: no fit, but it counts as done, and the locate button then includes the bus', async () => {
    const map0 = busMap();
    const ref = { current: map0 };
    const { rerender } = renderHook(({ ov, t }) => useJourneyMapOverlay(ref, ov, t), { initialProps: { ov: overlay('walk'), t: 0 } });
    act(() => hand(map0)); // the user is panning before the dot appears
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    rerender({ ov: overlay('walk'), t: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(lastFrame().length).toBeGreaterThan(5);
    await flush(60000);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2); // consumed: it does not fit when the gesture ends
  });

  it('a stretch is not a dot; nor is Preview, Ride, or a bus that is not wanted', async () => {
    mount(overlay('walk', { min: 12 }));
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    fitJourneyFrame.mockClear();
    mount({ ...overlay('walk'), view: 'detail', step: null });
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    fitJourneyFrame.mockClear();
    mount(overlay('ride'));
    await flush(1500);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
  });

  it('a hand-over to the next bus fits once more, as a new bus', async () => {
    const base = Date.now();
    const { rerender } = mount(overlay('board', { base }));
    await flush(1500);
    const fits = fitJourneyFrame.mock.calls.length;
    await flush(270000); // the first bus, due in 4 min, is 20 s past due
    const late = overlay('board', { base });
        late.journey.legs[1].departures = [{ atMin: 608.5, line: '16', headsign: 'Vinalesa', live: true, seenMs: Date.now(), targetMs: Date.now() + 4 * 60000 }]; // the ended row left the list
    late.journey.legs[1].departMin = 608.5; // the Journey moved on: a newer answer lacks the held bus and it is past due, so the card is on the next departure
    late.bus.nowMs = Date.now();
    rerender({ ov: late, t: 0 });
    await flush(1500);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1);
  });

  it('a second trip on the same Journey frames the bus again', async () => {
    // a fresh answer for the same bus, `min` minutes away: up to 5 is a dot, more is a stretch
    const answer = (min, extra) => {
      const o = overlay('walk', { min, extra });
      o.journey.legs[1].departures[0].seenMs = Date.now();
      return o;
    };
    const { rerender } = mount(answer(4));
    await flush(1500);
    rerender({ ov: answer(6.5, { view: 'detail', step: null }), t: 0 }); // trip ended, the bus is late
    await flush(1500);
    rerender({ ov: answer(6.5), t: 0 }); // Go again: a stretch
    await flush(1500);
    const fits = fitJourneyFrame.mock.calls.length;
    rerender({ ov: answer(4.5), t: 0 });
    await flush(1500);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1);
  });

  it('switch off: the frames and the number of fits are today\'s', async () => {
    localStorage.setItem('xarxa_bus_marker', '0'); resetBusMarkerSwitch();
    const { rerender } = mount(overlay('walk'));
    await flush(60000);
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    expect(lastFrame()).toEqual([[0, 0]]);
    rerender({ ov: overlay('board'), t: 0 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(lastFrame()).toEqual([[0, 0]]);
  });
});
