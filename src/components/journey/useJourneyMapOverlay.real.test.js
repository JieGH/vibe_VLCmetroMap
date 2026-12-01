// @vitest-environment jsdom
// The real stack: useJourneyMapOverlay + useRouteReveal + useJourneyRoutes + revealFlow + routeReveal + layersRendered + the planner's
// overlay build. Faked: the map (a recorder), the 2D context, the camera and the shape resolver. Simulated: no GL, no pixels.
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useJourneyMapOverlay } from './useJourneyMapOverlay';
import { fitJourneyFrame, setJourneyData, frameInPaddedView } from '../../utils/journeyMapLayers';
import { resolveLegShape, buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { createRouteReveal } from '../../utils/routeReveal/routeReveal';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../utils/journeyMapLayers', () => ({
  setJourneyData: vi.fn(), setNetworkHidden: vi.fn(), createJourneyMarkers: vi.fn(() => ({ place: vi.fn(), remove: vi.fn() })),
  JOURNEY_SOURCE: 'journey-overlay-src', frameInPaddedView: vi.fn(() => true), syncLiveFix: vi.fn(() => null), fitJourneyFrame: vi.fn(), removeJourneyOverlay: vi.fn(),
}));
vi.mock('../../services/journeyPlanner/journeyOverlay', async (orig) => { const a = await orig(); return { ...a, resolveLegShape: vi.fn(), buildJourneyOverlay: vi.fn(a.buildJourneyOverlay) }; });
let reveal; // the real reveal the flow made
vi.mock('../../utils/routeReveal/routeReveal', async (orig) => { const a = await orig(); return { createRouteReveal: vi.fn((...x) => { reveal = a.createRouteReveal(...x); return reveal; }) }; });

const realBuild = buildJourneyOverlay.getMockImplementation();
const [base] = SAMPLE_JOURNEY_PLAN.journeys;
const det = (journey = base, extra = {}) => ({ journey, view: 'detail', step: null, position: null, ...extra });
const moveOrigin = (j, to) => ({ ...j, legs: j.legs.map((l, i) => (i === 0 ? { ...l, from: { ...l.from, coordinates: to } } : l)) }); // a re-plan from a moved fix
const otherLine = (j) => ({ ...j, legs: j.legs.map((l, i) => (i === 1 ? { ...l, lines: ['9'], departMin: -1 } : l)) });
const otherDestination = (j) => ({ ...j, legs: j.legs.map((l, i, a) => (i === a.length - 1 ? { ...l, to: { ...l.to, coordinates: [-0.36, 39.47] } } : l)) });
const NEW = [[-0.3429, 39.4664], [-0.35, 39.468], [-0.3709, 39.4701]];
const OLD = [[-0.3429, 39.4664], [-0.34, 39.465], [-0.3709, 39.4701]];

const mkCtx = () => { const c = {}; ['beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'arc', 'setTransform', 'clearRect', 'setLineDash', 'addColorStop'].forEach((k) => { c[k] = () => {}; }); c.createRadialGradient = () => ({ addColorStop() {} }); return c; };
const mkMap = () => {
  const L = {}; const host = document.createElement('div'); const gl = document.createElement('canvas'); host.append(gl);
  const el = document.createElement('div'); el.append(host); document.body.append(el);
  Object.defineProperty(el, 'clientWidth', { value: 390 }); Object.defineProperty(el, 'clientHeight', { value: 844 });
  const m = {
    L, moving: false, isMoving: () => m.moving,
    on(t, f) { (L[t] ??= new Set()).add(f); }, once(t, f) { m.on(t, f); }, off(t, f) { L[t]?.delete(f); },
    emit(t, e = {}) { [...(L[t] ?? [])].forEach((f) => f(e)); }, n: () => Object.values(L).reduce((a, s) => a + s.size, 0),
    project: (c) => ({ x: 195 + (c[0] + 0.357) * 20000, y: 400 - (c[1] - 39.47) * 20000 }),
    getContainer: () => el, getCanvasContainer: () => host, getCanvas: () => gl, getZoom: () => 14, getSource: () => ({}),
  };
  return m;
};
let map; let jobs; let camMode; let camTimers;
const canvases = () => document.querySelectorAll('canvas[data-route-reveal]').length;
const flush = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const mount = (o = det()) => { const ref = { current: map }; return renderHook(({ ov }) => useJourneyMapOverlay(ref, ov), { initialProps: { ov: o } }); };
const layers = () => setJourneyData.mock.calls.map((c) => c[1]);
const finishReveal = () => flush(3500); // the reveal, the handover (the fake map never reports, so the 1500 ms safety net) and the fade
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  document.body.innerHTML = ''; map = mkMap(); camMode = 'async'; camTimers = [];
  [fitJourneyFrame, setJourneyData, createRouteReveal, buildJourneyOverlay].forEach((f) => f.mockClear());
  buildJourneyOverlay.mockImplementation(realBuild);
  frameInPaddedView.mockReturnValue(true);
  jobs = (leg) => Promise.resolve(leg.type === 'walk' ? null : NEW);
  resolveLegShape.mockImplementation((leg) => jobs(leg));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function ctx() { return this === map.getCanvas() ? null : mkCtx(); });
  globalThis.devicePixelRatio = 2;
  Object.defineProperty(document, 'hidden', { value: false, configurable: true, writable: true });
  fitJourneyFrame.mockImplementation((m, _f, o = {}) => {
    if (camMode === 'interrupt') { m.moving = true; m.emit('moveend'); return; } // fitBounds stops an earlier ease: its moveend fires inside the call
    if (camMode === 'still') { m.moving = false; return; }
    m.moving = true; camTimers.push(setTimeout(() => { m.moving = false; m.emit('moveend'); }, o.duration ?? 400));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('route reveal, real stack', () => {
  it('plays at 400 ms with a 200 ms first fit, draws once at the handover, then leaves nothing behind', async () => {
    const { unmount } = mount();
    expect(createRouteReveal.mock.calls[0][1]).toMatchObject({ durationMs: 400 });
    expect(fitJourneyFrame.mock.lastCall[2]).toMatchObject({ view: 'detail', duration: 200 });
    await flush(100);
    expect(canvases()).toBe(1); expect(setJourneyData).not.toHaveBeenCalled(); // the preview, no straight layers
    await finishReveal();
    expect(layers()).toHaveLength(1); expect(layers()[0].lines[1].coords).toBe(NEW); expect(canvases()).toBe(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('1 a stale re-plan with the same id (first Leg starts elsewhere) neither replays nor refits; another Destination or a reopen plays', async () => {
    const { rerender } = mount();
    await finishReveal();
    const fits = fitJourneyFrame.mock.calls.length; const made = createRouteReveal.mock.calls.length;
    rerender({ ov: det(moveOrigin(base, [-0.345, 39.4685])) });
    await flush(1500);
    expect(canvases()).toBe(0); expect(fitJourneyFrame.mock.calls.length).toBe(fits); expect(createRouteReveal.mock.calls.length).toBe(made);
    rerender({ ov: det(otherDestination(base)) });
    await flush(50);
    expect(canvases()).toBe(1); expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1); // a new Destination plays
    await finishReveal();
    rerender({ ov: null }); rerender({ ov: det(base) }); await flush(50);
    expect(canvases()).toBe(1); // closed and reopened
  });

  it.each([['a route came and nobody dragged', true, false, 2], ['no route came', false, false, 1], ['a route came and the user dragged', true, true, 1]])('2 the routes refit is held during the reveal, then runs only if %s', async (_n, route, drag, fits) => {
    frameInPaddedView.mockReturnValue(false);
    jobs = (leg) => (leg.type === 'walk' || !route ? Promise.resolve(null) : new Promise((r) => setTimeout(() => r(NEW), 900))); // lands while the reveal runs
    if (!route) jobs = () => new Promise(() => {});
    const { unmount } = mount();
    await flush(1000);
    if (drag) act(() => map.emit('movestart', { originalEvent: {} }));
    await flush(200); // the route is in, the reveal is not over
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
    await finishReveal();
    expect(fitJourneyFrame).toHaveBeenCalledTimes(fits);
    unmount();
  });

  it('3 a slow shape of a superseded Line is dropped; the new Line never draws with the old shape', async () => {
    const slow = deferred(); const slowNew = deferred(); let calls = 0;
    jobs = (leg) => (leg.type === 'walk' ? Promise.resolve(null) : (++calls === 1 ? slow.promise : slowNew.promise));
    const { rerender } = mount();
    await flush(900); // reveal ran over a straight ride, its shape pending
    rerender({ ov: det(otherLine(base)) });
    await flush(10);
    slow.resolve(OLD); await flush(50);
    slowNew.resolve(NEW); await flush(2000);
    const rideLines = layers().map((d) => d.lines[1].coords);
    expect(rideLines.every((c) => c !== OLD)).toBe(true); // the old Line's shape never lands
    expect(rideLines.at(-1)).toBe(NEW);
  });

  it('4 a moveend fired inside fitBounds (the interrupted ease) does not end the zoom; a fit with nothing to move resolves at once', async () => {
    camMode = 'interrupt';
    mount();
    await flush(500); // zoom 200 + shape wait: it would be running by now if the stray moveend counted
    expect(reveal.state).toBe('preview');
    act(() => { map.moving = false; map.emit('moveend'); }); // our own move ends
    await flush(20);
    expect(reveal.state).toBe('running');
    document.body.innerHTML = ''; map = mkMap(); camMode = 'still'; createRouteReveal.mockClear();
    mount(det(otherDestination(base)));
    await flush(10);
    expect(reveal.state).toBe('running');
  });

  it('5 a missing 2D context falls back to today\'s drawing at once, with the normal 400 ms fit', async () => {
    HTMLCanvasElement.prototype.getContext.mockReturnValue(null);
    mount();
    expect(layers()).toHaveLength(1);
    expect(createRouteReveal).not.toHaveBeenCalled();
    expect(fitJourneyFrame.mock.lastCall[2].duration).toBeUndefined(); // fitJourneyFrame's own default, 400 ms
    expect(canvases()).toBe(0);
  });

  it('6 a build that throws after the preview clears the canvas and shows the normal route; a late shape that throws is not an unhandled rejection', async () => {
    buildJourneyOverlay.mockImplementation((...a) => { if (canvases() === 1) throw new Error('boom'); return realBuild(...a); });
    mount();
    await flush(900);
    expect(canvases()).toBe(0);
    expect(layers().length).toBeGreaterThanOrEqual(1); // today's drawing
    buildJourneyOverlay.mockImplementation(realBuild);
    // late shape + a build that throws in fadeLate
    document.body.innerHTML = ''; map = mkMap(); setJourneyData.mockClear();
    const late = deferred(); jobs = (leg) => (leg.type === 'walk' ? Promise.resolve(null) : late.promise);
    const unhandled = []; const onUnhandled = (e) => unhandled.push(e); process.on('unhandledRejection', onUnhandled);
    mount(det(otherDestination(base)));
    await finishReveal();
    reveal.crossfade = () => Promise.reject(new Error('late')); // the late leg's cross-fade fails
    late.resolve(NEW); await flush(500);
    process.off('unhandledRejection', onUnhandled);
    expect(unhandled).toEqual([]);
    expect(canvases()).toBe(0);
  });

  it('shapes that never settle do not hang the reveal: it starts 600 ms after the zoom and finishes', async () => {
    jobs = () => new Promise(() => {});
    mount();
    await flush(200 + 590);
    expect(reveal.state).toBe('preview');
    await flush(30);
    expect(reveal.state).toBe('running');
    await finishReveal();
    expect(layers()).toHaveLength(1); expect(canvases()).toBe(0);
  });

  it('the reveal\'s own camera move is not a gesture; a real hand start skips the animation', async () => {
    mount();
    await flush(50);
    map.emit('movestart', {}); // the fit's own start: no originalEvent
    await flush(1500);
    expect(reveal.state).not.toBe('idle'); // it played (a canvas existed past the zoom)
    expect(layers()).toHaveLength(1);
    document.body.innerHTML = ''; map = mkMap(); createRouteReveal.mockClear(); setJourneyData.mockClear();
    mount(det(otherDestination(base)));
    await flush(50);
    act(() => map.emit('movestart', { originalEvent: {} }));
    await flush(300);
    expect(layers().length).toBeGreaterThanOrEqual(1); // skipped: layers at once, no 400 ms reveal
    expect(reveal.state === 'running').toBe(false);
  });

  it.each([['zooming', 100], ['waiting for shapes', 400], ['revealing', 900], ['fading', 1400], ['after it', 4000]])('unmount while %s leaves no canvas, timer, frame or listener', async (_n, at) => {
    jobs = (leg) => (leg.type === 'walk' ? Promise.resolve(null) : new Promise(() => {})); // the ride shape never settles
    const spies = ['addEventListener', 'removeEventListener'].map((k) => [vi.spyOn(window, k), vi.spyOn(document, k), vi.spyOn(map.getContainer(), k)]);
    const net = () => { const t = {}; const types = ['resize', 'orientationchange', 'visibilitychange', 'wheel', 'pointerdown', 'webglcontextlost']; spies[0].forEach((s) => s.mock.calls.forEach(([n]) => { if (types.includes(n)) t[n] = (t[n] ?? 0) + 1; })); spies[1].forEach((s) => s.mock.calls.forEach(([n]) => { if (types.includes(n)) t[n] = (t[n] ?? 0) - 1; })); return Object.values(t).filter(Boolean); };
    const { unmount } = mount();
    await flush(at);
    camTimers.forEach(clearTimeout);
    unmount();
    expect(canvases()).toBe(0); expect(vi.getTimerCount()).toBe(0); expect(map.n()).toBe(0); expect(net()).toEqual([]);
  });
});
