// @vitest-environment jsdom
// jsdom stubs for the map, the 2D context, rAF and time. Everything here is SIMULATED: real GL, real gestures and real pixels are in the CDP checks.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRouteReveal } from './routeReveal.js';

const mkCtx = () => {
  const calls = { lineTo: 0, stroke: 0 }; const c = { calls };
  ['beginPath', 'moveTo', 'closePath', 'fill', 'arc', 'setTransform', 'clearRect', 'setLineDash', 'addColorStop'].forEach((k) => { c[k] = () => {}; });
  c.lineTo = () => { calls.lineTo++; }; c.stroke = () => { calls.stroke++; };
  c.createRadialGradient = () => ({ addColorStop() {} });
  return c;
};
const mkMap = ({ w = 390, h = 844, project } = {}) => {
  const L = {}; const host = document.createElement('div'); const gl = document.createElement('canvas'); host.append(gl);
  const el = document.createElement('div'); el.append(host); document.body.append(el);
  Object.defineProperty(el, 'clientWidth', { get: () => m.w, configurable: true }); Object.defineProperty(el, 'clientHeight', { get: () => m.h, configurable: true });
  const m = {
    w, h, host, gl, el, L, projectCalls: 0, shift: 0,
    on(t, f) { (L[t] ??= new Set()).add(f); }, off(t, f) { L[t]?.delete(f); },
    emit(t, e = {}) { [...(L[t] ?? [])].forEach((f) => f(e)); },
    listeners: () => Object.values(L).reduce((n, s) => n + s.size, 0),
    project(c) { m.projectCalls++; return project ? project(c) : { x: 100 + (c[0] - 0) * 1e5 + m.shift, y: 400 - c[1] * 1e5 }; },
    getContainer: () => el, getCanvasContainer: () => host, getCanvas: () => gl,
  };
  return m;
};
const LINES = [{ coords: [[0, 0], [0.001, 0], [0.001, 0.001]], color: '#00a651' }, { coords: [[0.001, 0.001], [0.002, 0.001]], color: '#ff0000', dash: true }];
const DOTS = [{ coord: [0, 0], color: '#00a651', ring: true }, { coord: [0.001, 0.0005], color: '#00a651' }, { coord: [0.002, 0.001], color: '#00a651', ring: true }];

let map; let ctx; let handovers; let dark; let media;
const mk = (o = {}) => createRouteReveal(map, { durationMs: 300, isDark: () => dark, onHandover: () => { handovers++; return o.handover?.(); }, ...o });
const canvases = () => document.querySelectorAll('canvas[data-route-reveal]').length;
const flush = async (ms) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  document.body.innerHTML = ''; map = mkMap(); ctx = mkCtx(); handovers = 0; dark = true; media = {};
  HTMLCanvasElement.prototype.getContext = function getContext() { return this === map.gl ? null : ctx; };
  globalThis.devicePixelRatio = 3;
  globalThis.matchMedia = (q) => { const l = new Set(); return (media[q] ??= { matches: false, addEventListener: (_, f) => l.add(f), removeEventListener: (_, f) => l.delete(f), fire(v) { this.matches = v; [...l].forEach((f) => f({ matches: v })); }, size: () => l.size }); };
  Object.defineProperty(document, 'hidden', { value: false, configurable: true, writable: true });
});
afterEach(() => { vi.useRealTimers(); });

describe('routeReveal', () => {
  it('10 idle: no canvas before start and after the reveal; no timers, no listeners left', async () => {
    const r = mk(); expect(canvases()).toBe(0);
    const p = r.start({ lines: LINES, dots: DOTS }); expect(canvases()).toBe(1);
    await flush(300 + 400); expect(await p).toBe('done');
    expect(canvases()).toBe(0); expect(handovers).toBe(1); expect(map.listeners()).toBe(0); expect(vi.getTimerCount()).toBe(0);
    const frames = r.stats.frames; await flush(2000); expect(r.stats.frames).toBe(frames);
  });
  it('a stop the head reaches has a fixed size: no expanding ring, no pop', async () => {
    const radii = new Set(); ctx.arc = (x, y, rad) => { if (x === 200 && y === 350) radii.add(rad); };
    const r = mk(); r.start({ lines: LINES, dots: [DOTS[1]] });
    await flush(700);
    expect([...radii].sort()).toEqual([2.2, 3.5]); // dim before, full after
  });
  it('draws only the walk in the colour the map layer gives walks (#458)', async () => {
    const used = new Set(); Object.defineProperty(ctx, 'strokeStyle', { set: (v) => used.add(v), get: () => '' });
    mk({ walkColor: () => '#94a3b8' }).start({ lines: LINES, dots: [] }); await flush(700);
    expect(used).toContain('#94a3b8'); expect(used).toContain('#00a651'); expect(used).not.toContain('#ff0000');
  });
  it('9 canvas is aria-hidden, pointer-events none, sized to the container with DPR capped at 2', () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); const cv = document.querySelector('canvas[data-route-reveal]');
    expect(cv.getAttribute('aria-hidden')).toBe('true'); expect(cv.style.pointerEvents).toBe('none');
    expect([cv.width, cv.height]).toEqual([780, 1688]); // 390x844 at DPR 3 -> capped 2
    r.destroy();
  });
  it('13 z-order: the canvas sits right after the GL canvas, before markers added later or earlier', () => {
    const early = document.createElement('div'); early.className = 'maplibregl-marker'; map.host.append(early);
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); const late = document.createElement('div'); map.host.append(late);
    const kids = [...map.host.children]; const i = kids.findIndex((k) => k.tagName === 'CANVAS' && k.dataset.routeReveal);
    expect(kids[i - 1]).toBe(map.gl); expect(kids.indexOf(early)).toBeGreaterThan(i); expect(kids.indexOf(late)).toBeGreaterThan(i); r.destroy();
  });
  it('1 a user gesture completes the reveal at once; a programmatic ease does not', async () => {
    const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); await flush(50);
    map.emit('movestart', {}); await flush(30); expect(handovers).toBe(0);
    map.emit('movestart', { originalEvent: { type: 'touchstart' } }); expect(handovers).toBe(1);
    await flush(400); expect(await p).toBe('done'); expect(canvases()).toBe(0);
  });
  it('1 line stays glued: a move event reprojects and redraws with the new camera', async () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); await flush(40);
    const before = map.projectCalls; map.shift = 50; map.emit('move'); expect(map.projectCalls).toBeGreaterThan(before); r.destroy();
  });
  it('2 resize / rotation / sheet height change resize the canvas; a DPR change is picked up on the next frame', async () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); const cv = document.querySelector('canvas[data-route-reveal]');
    map.w = 844; map.h = 390; map.emit('resize'); expect([cv.width, cv.height]).toEqual([1688, 780]);
    map.h = 500; map.emit('resize'); expect(cv.height).toBe(1000);
    globalThis.devicePixelRatio = 1; await flush(20); expect([cv.width, cv.height]).toEqual([844, 500]);
    globalThis.devicePixelRatio = 1.5; globalThis.dispatchEvent(new Event('resize')); expect(cv.width).toBe(1266); r.destroy();
  });
  it('2 another camera ease mid-reveal (move events, no originalEvent) never ends or restarts the reveal', async () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); await flush(60);
    for (let i = 0; i < 5; i++) { map.emit('movestart', {}); map.emit('move'); map.emit('moveend'); } expect(handovers).toBe(0); expect(canvases()).toBe(1);
    await flush(400); expect(handovers).toBe(1);
  });
  it('3 20 rapid starts: one canvas, one handover, balanced listeners, no timers or rAF left, stale handover cannot touch the new run', async () => {
    let release; const slow = new Promise((r) => { release = r; });
    const r = mk({ handover: () => (handovers === 1 ? slow : undefined) });
    r.start({ lines: LINES, dots: DOTS }); await flush(310); // run 1 is in its handover, waiting for slow
    for (let i = 0; i < 20; i++) { r.start({ lines: LINES, dots: DOTS }); expect(canvases()).toBe(1); await flush(10); }
    release(); await flush(0); expect(canvases()).toBe(1); // stale run 1 resolving did not remove the canvas of the newest run
    await flush(600); expect(canvases()).toBe(0); expect(map.listeners()).toBe(0); expect(vi.getTimerCount()).toBe(0);
    expect(handovers).toBe(2); // run 1 (already handing over) and the newest; the 19 cancelled ones never handed over
  });
  it('3 cancel mid-reveal: no handover, canvas gone, resolves cancelled; destroy then start is a no-op', async () => {
    const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); await flush(100); r.cancel();
    expect(await p).toBe('cancelled'); expect(canvases()).toBe(0); expect(handovers).toBe(0); expect(map.listeners()).toBe(0); expect(vi.getTimerCount()).toBe(0);
    r.destroy(); expect(await r.start({ lines: LINES, dots: DOTS })).toBe('cancelled'); expect(canvases()).toBe(0);
  });
  it('4 style.load (theme flip) mid-reveal redraws in the new theme and keeps going; webglcontextlost ends it', async () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); await flush(60);
    const used = []; ctx.createRadialGradient = () => { used.push(dark); return { addColorStop() {} }; };
    dark = false; map.emit('style.load'); expect(used.length).toBeGreaterThan(0); expect(used.every((d) => d === false)).toBe(true); expect(handovers).toBe(0);
    map.gl.dispatchEvent(new Event('webglcontextlost')); expect(handovers).toBe(1); await flush(300); expect(canvases()).toBe(0);
  });
  it('4 style.load during the fade keeps the final picture on the canvas (no restart)', async () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); await flush(310); expect(handovers).toBe(1);
    const cv = document.querySelector('canvas[data-route-reveal]'); map.emit('style.load'); expect(cv.isConnected).toBe(true); await flush(400); expect(canvases()).toBe(0);
  });
  it('5 crossfade: canvas shows the old line, commit swaps the layers once, canvas fades out in 150 ms, then gone', async () => {
    const commit = vi.fn(); const r = mk(); const p = r.crossfade([LINES[0]], commit);
    expect(canvases()).toBe(1); expect(commit).toHaveBeenCalledTimes(1); expect(ctx.calls.stroke).toBeGreaterThan(0);
    await flush(1); const cv = document.querySelector('canvas[data-route-reveal]'); expect(cv.style.opacity).toBe('0'); expect(cv.style.transition).toContain('150ms');
    await flush(250); expect(await p).toBe('done'); expect(canvases()).toBe(0); expect(map.listeners()).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('5 crossfade while a reveal runs only commits (no second canvas)', () => {
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); const commit = vi.fn(); r.crossfade([LINES[0]], commit); expect(commit).toHaveBeenCalled(); expect(canvases()).toBe(1); r.destroy();
  });
  it('7 hidden tab mid-reveal ends it at once; resumed page has the final state', async () => {
    const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); await flush(80);
    document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(handovers).toBe(1); await flush(250); expect(await p).toBe('done'); expect(canvases()).toBe(0);
  });
  it('7 rAF stalled (never fires): the hard timeout still hands over at duration + 40 ms and the canvas is gone by duration + 400', async () => {
    globalThis.requestAnimationFrame = () => 1; const r = mk(); const t0 = performance.now(); const p = r.start({ lines: LINES, dots: DOTS });
    await flush(339); expect(handovers).toBe(0); await flush(2); expect(handovers).toBe(1);
    await flush(60); expect(canvases()).toBe(1); // still fading (150 ms)
    await flush(150); expect(performance.now() - t0).toBeLessThanOrEqual(300 + 400); expect(canvases()).toBe(0); expect(await p).toBe('done');
  });
  it('7 a 200 ms main-thread block (time jumps) before and during: progress is time based, ends on duration', async () => {
    const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); await flush(100); vi.setSystemTime(Date.now() + 0); await vi.advanceTimersByTimeAsync(200); // the block
    await flush(5); expect(handovers).toBe(1); await flush(300); expect(await p).toBe('done'); expect(canvases()).toBe(0);
  });
  it('8 degenerate data never throws and always ends with a handover', async () => {
    const cases = {
      walkOnly: { lines: [{ coords: [[0, 0], [0.0005, 0]], color: '#888', dash: true }], dots: [] },
      oneStop: { lines: [{ coords: [[0, 0], [0.001, 0]], color: '#0f0' }], dots: [{ coord: [0, 0], color: '#0f0', ring: true }, { coord: [0.001, 0], color: '#0f0', ring: true }] },
      zeroLen: { lines: [{ coords: [[0, 0], [0, 0]], color: '#0f0' }, LINES[0]], dots: DOTS },
      dup: { lines: [{ coords: [[0, 0], [0, 0], [0.001, 0], [0.001, 0], [0.002, 0]], color: '#0f0' }], dots: DOTS },
      twoPts: { lines: [{ coords: [[0, 0], [0.002, 0]], color: '#0f0' }], dots: DOTS },
      many: { lines: [{ coords: Array.from({ length: 5000 }, (_, i) => [i * 1e-6, Math.sin(i / 30) * 1e-4]), color: '#0f0' }], dots: DOTS },
      loop: { lines: [{ coords: [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]], color: '#0f0' }], dots: [{ coord: [0, 0], color: '#0f0' }, { coord: [0, 0], color: '#0f0', ring: true }] },
      nan: { lines: [{ coords: [[0, 0], [NaN, 1], [null, null], [0.001, 0], undefined, [0.002, 0]], color: '#0f0' }], dots: [{ coord: [NaN, 0] }, { coord: null }, ...DOTS] },
      empty: { lines: [], dots: [] }, none: {}, badColor: { lines: [{ coords: LINES[0].coords, color: undefined }], dots: [{ coord: [0, 0], color: 'nope' }] },
    };
    for (const [name, data] of Object.entries(cases)) {
      handovers = 0; const r = mk(); let p; expect(() => { p = r.start(data); }, name).not.toThrow(); await flush(800);
      expect(await p, name).toBe('done'); expect(handovers, name).toBe(1); expect(canvases(), name).toBe(0); expect(vi.getTimerCount(), name).toBe(0);
    }
  });
  it('8 route fully off screen: no canvas, handover at once; partly off screen animates', async () => {
    const off = mkMap({ project: (c) => ({ x: 5000 + c[0] * 1e5, y: 5000 }) }); map = off; const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); expect(canvases()).toBe(0); expect(await p).toBe('done'); expect(handovers).toBe(1);
    document.body.innerHTML = ''; map = mkMap({ project: (c) => ({ x: 380 + c[0] * 1e5, y: 400 }) }); const r2 = mk(); r2.start({ lines: LINES, dots: DOTS }); expect(canvases()).toBe(1); r2.destroy();
  });
  it('9 prefers-reduced-motion: straight to the layers, no canvas; toggled live mid-reveal it ends the reveal', async () => {
    media['(prefers-reduced-motion: reduce)'] = { matches: true, addEventListener() {}, removeEventListener() {} };
    const r = mk(); const p = r.start({ lines: LINES, dots: DOTS }); expect(canvases()).toBe(0); expect(await p).toBe('done'); expect(handovers).toBe(1); r.preview({ dots: DOTS }); expect(canvases()).toBe(0);
    media['(prefers-reduced-motion: reduce)'] = undefined; delete media['(prefers-reduced-motion: reduce)']; handovers = 0;
    const r2 = mk(); r2.start({ lines: LINES, dots: DOTS }); await flush(50); media['(prefers-reduced-motion: reduce)'].fire(true); expect(handovers).toBe(1);
  });
  it('9 prefers-contrast: more draws the plain line only (no glow gradients)', async () => {
    let grads = 0; ctx.createRadialGradient = () => { grads++; return { addColorStop() {} }; };
    media['(prefers-contrast: more)'] = { matches: true, addEventListener() {}, removeEventListener() {} };
    const r = mk(); r.start({ lines: LINES, dots: DOTS }); await flush(150); expect(grads).toBe(0); expect(ctx.calls.stroke).toBeGreaterThan(0); r.destroy();
  });
  it('11 canvas 2D unavailable (getContext null or throws): straight to the final layers', async () => {
    HTMLCanvasElement.prototype.getContext = () => null; let r = mk(); expect(await r.start({ lines: LINES, dots: DOTS })).toBe('done'); expect(handovers).toBe(1); expect(canvases()).toBe(0);
    HTMLCanvasElement.prototype.getContext = () => { throw new Error('no 2d'); }; r = mk(); expect(await r.start({ lines: LINES, dots: DOTS })).toBe('done'); expect(handovers).toBe(2); expect(canvases()).toBe(0);
    expect(() => r.preview({ dots: DOTS })).not.toThrow();
  });
  it('preview shows dim dots, follows the camera, and start() reuses the canvas without a gap', async () => {
    const r = mk(); r.preview({ dots: DOTS }); expect(canvases()).toBe(1); const cv = document.querySelector('canvas[data-route-reveal]'); const b = map.projectCalls; map.emit('move'); expect(map.projectCalls).toBeGreaterThan(b);
    r.start({ lines: LINES, dots: DOTS }); expect(document.querySelector('canvas[data-route-reveal]')).toBe(cv); r.destroy(); expect(canvases()).toBe(0);
  });
  it('1 handover: layers 500 ms late keep the canvas opaque and present until they report; then it fades', async () => {
    let release; const r = mk({ handover: () => new Promise((res) => { release = res; }) }); const p = r.start({ lines: LINES, dots: DOTS });
    await flush(300 + 40 + 500); const cv = document.querySelector('canvas[data-route-reveal]'); expect(cv).not.toBeNull(); expect(cv.style.opacity).toBe('1');
    release(); await flush(1); expect(cv.style.opacity).toBe('0'); await flush(200); expect(await p).toBe('done'); expect(canvases()).toBe(0);
  });
  it('1 handover: layers that never report still end by the 2500 ms safety net (canvas opaque until then)', async () => {
    const r = mk({ handover: () => new Promise(() => {}) }); const p = r.start({ lines: LINES, dots: DOTS });
    await flush(300 + 2400); expect(document.querySelector('canvas[data-route-reveal]').style.opacity).toBe('1'); await flush(400); expect(await p).toBe('done'); expect(canvases()).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('1 context loss and gesture end the reveal but keep the canvas opaque until the layers report', async () => {
    let release; const r = mk({ handover: () => new Promise((res) => { release = res; }) }); r.start({ lines: LINES, dots: DOTS }); await flush(50);
    map.gl.dispatchEvent(new Event('webglcontextlost')); await flush(1000); const cv = document.querySelector('canvas[data-route-reveal]'); expect(cv.style.opacity).toBe('1'); release(); await flush(300); expect(canvases()).toBe(0);
    handovers = 0; const r2 = mk({ handover: () => new Promise((res) => { release = res; }) }); r2.start({ lines: LINES, dots: DOTS }); await flush(50); map.emit('movestart', { originalEvent: {} }); await flush(1000);
    expect(document.querySelector('canvas[data-route-reveal]').style.opacity).toBe('1'); release(); await flush(300); expect(canvases()).toBe(0);
  });
  it('a throwing onHandover or a handover that never settles still ends cleanly', async () => {
    const r = mk({ handover: () => new Promise(() => {}) }); const p = r.start({ lines: LINES, dots: DOTS }); await flush(300 + 2500 + 250); expect(await p).toBe('done'); expect(canvases()).toBe(0);
    const bad = createRouteReveal(map, { onHandover: () => { throw new Error('x'); } }); const q = bad.start({ lines: LINES, dots: DOTS }); await flush(800); expect(await q).toBe('done');
  });
});
