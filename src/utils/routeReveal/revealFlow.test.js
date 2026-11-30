// @vitest-environment jsdom
// Flow tests with a fake map, a fake reveal and fake timers. SIMULATED: no browser, no real planner or shapes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRevealFlow } from './revealFlow.js';

const mkJourney = (id, n = 3, extra = {}) => ({ id, legs: Array.from({ length: n }, (_, i) => ({ i })), ...extra });
let log; let map; let reveal; let startResolve; let shapeImpl; let layers; let fcMs;
const mkMap = () => { const L = {}; return { L, on(t, f) { (L[t] ??= new Set()).add(f); }, off(t, f) { L[t]?.delete(f); }, emit(t, e) { [...(L[t] ?? [])].forEach((f) => f(e)); }, n: () => Object.values(L).reduce((a, s) => a + s.size, 0) }; };
const build = (j, shapes) => ({ lines: j.legs.map((_, i) => ({ coords: shapes.get(i) ?? [[i, 0], [i + 1, 0]], color: j.color ?? '#0f0' })), dots: [], frame: [[0, 0]] });
const mk = (o = {}) => {
  let handover;
  const flow = createRevealFlow({
    map, zoomMs: 150, build, idOf: (j) => j.id,
    makeReveal: (h) => { handover = h; reveal = { preview: vi.fn(() => log.push('preview')), start: vi.fn((_d) => { log.push('start'); return new Promise((r) => { startResolve = () => { handover(); r('done'); }; }); }), crossfade: vi.fn(async (old, commit) => { log.push(`xfade:${old.length}`); await commit(); }), cancel: vi.fn(), destroy: vi.fn() }; return reveal; },
    putLayers: (d) => { layers.push(d); log.push('layers'); },
    fitCamera: async (f, ms) => { fcMs = ms; await new Promise((r) => setTimeout(r, 150)); },
    resolveShape: (leg, i) => shapeImpl(leg, i), ...o,
  });
  return flow;
};
const ok = (ms, i) => new Promise((r) => setTimeout(() => r([[i, 0], [i + 0.5, 0.1], [i + 1, 0]]), ms));
const flush = (ms) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); log = []; layers = []; map = mkMap(); shapeImpl = (l, i) => ok(10, i); });
afterEach(() => { vi.useRealTimers(); });

describe('revealFlow', () => {
  it('5 all shapes resolve inside the wait: reveal starts after zoom with every real shape, no cross-fade', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(150); await flush(5);
    expect(reveal.start).toHaveBeenCalledTimes(1); expect(reveal.start.mock.calls[0][0].lines.every((l) => l.coords.length === 3)).toBe(true);
    startResolve(); await flush(1); expect(reveal.crossfade).not.toHaveBeenCalled(); expect(fcMs).toBe(150);
  });
  it('5 slow shapes: waits at most 600 ms after the zoom, reveals straight for missing legs, late legs cross-fade after', async () => {
    shapeImpl = (l, i) => (i === 1 ? ok(2000, i) : ok(10, i)); const f = mk(); f.open(mkJourney('A'));
    await flush(150 + 599); expect(reveal.start).not.toHaveBeenCalled(); await flush(2); expect(reveal.start).toHaveBeenCalledTimes(1);
    const lines = reveal.start.mock.calls[0][0].lines; expect(lines.map((l) => l.coords.length)).toEqual([3, 2, 3]); // leg 1 straight
    startResolve(); await flush(1); expect(layers.at(-1).lines[1].coords.length).toBe(2); // handover committed what was animated
    await flush(1500); expect(reveal.crossfade).toHaveBeenCalledTimes(1); expect(log).toContain('xfade:1'); expect(layers.at(-1).lines[1].coords.length).toBe(3);
  });
  it('5 a leg that resolves during the reveal cross-fades after the handover, never snaps mid-animation', async () => {
    shapeImpl = (l, i) => (i === 2 ? ok(1000, i) : ok(10, i)); const f = mk(); f.open(mkJourney('A')); await flush(150 + 601); expect(reveal.start).toHaveBeenCalled();
    await flush(300); expect(layers.length).toBe(0); startResolve(); await flush(1); expect(log.filter((x) => x.startsWith('xfade')).length).toBe(1);
  });
  it('5 partly failing: failing legs stay straight, nothing throws, no cross-fade for them', async () => {
    shapeImpl = (l, i) => (i === 0 ? Promise.reject(new Error('x')) : i === 1 ? Promise.resolve(null) : ok(5, i)); const f = mk(); f.open(mkJourney('A')); await flush(160);
    expect(reveal.start.mock.calls[0][0].lines.map((l) => l.coords.length)).toEqual([2, 2, 3]); startResolve(); await flush(50); expect(reveal.crossfade).not.toHaveBeenCalled();
  });
  it('5 all legs fail / offline: reveals over straight lines once, no wait beyond the zoom', async () => {
    shapeImpl = () => Promise.reject(new Error('offline')); const f = mk(); f.open(mkJourney('A')); await flush(151);
    expect(reveal.start).toHaveBeenCalledTimes(1); expect(reveal.start.mock.calls[0][0].lines.every((l) => l.coords.length === 2)).toBe(true); startResolve(); await flush(50); expect(reveal.crossfade).not.toHaveBeenCalled();
  });
  it('5 null / empty / one-point shapes count as failed', async () => {
    shapeImpl = (l, i) => Promise.resolve([null, [], [[0, 0]]][i]); const f = mk(); f.open(mkJourney('A')); await flush(151);
    expect(reveal.start.mock.calls[0][0].lines.every((l) => l.coords.length === 2)).toBe(true);
  });
  it('6 live tick during the reveal does not restart it; applied (new colour) after the handover', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(165); f.update(mkJourney('A', 3, { color: '#f0f' })); f.update(mkJourney('A', 3, { color: '#00f' }));
    expect(reveal.start).toHaveBeenCalledTimes(1); expect(reveal.cancel).toHaveBeenCalledTimes(1); // only the close() before the first open
    startResolve(); await flush(1); expect(layers.at(-1).lines[0].color).toBe('#00f'); expect(reveal.start).toHaveBeenCalledTimes(1);
  });
  it('6 live tick after the reveal updates layers without replay; a walk re-route (same id, new shape) neither', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(165); startResolve(); await flush(5); const n = layers.length;
    f.update(mkJourney('A', 3, { color: '#f0f' })); expect(layers.length).toBe(n + 1); f.update(mkJourney('A', 3, { color: '#f0f' })); expect(reveal.start).toHaveBeenCalledTimes(1); expect(reveal.preview).toHaveBeenCalledTimes(1);
  });
  it('6 plays once per id: open() again with the same id (back from On trip) does not replay; close() then open() does', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(165); startResolve(); await flush(5);
    await f.open(mkJourney('A')); expect(reveal.start).toHaveBeenCalledTimes(1); f.close(); f.open(mkJourney('A')); await flush(165); expect(reveal.start).toHaveBeenCalledTimes(2);
  });
  it('3 switching A -> B quickly: A never reveals, stale shapes of A never land, B plays once', async () => {
    shapeImpl = (l, i) => ok(300, i); const f = mk(); f.open(mkJourney('A')); await flush(100); f.open(mkJourney('B')); await flush(1000);
    expect(reveal.start).toHaveBeenCalledTimes(1); startResolve(); await flush(50); expect(layers.every((d) => d.lines.length === 3)).toBe(true); expect(f.id).toBe('|B');
  });
  it('3 20 rapid switches: one reveal for the last, no leaked listeners or timers', async () => {
    const f = mk(); for (let i = 0; i < 20; i++) { f.open(mkJourney(`J${i}`)); await flush(10); }
    await flush(400); expect(reveal.start).toHaveBeenCalledTimes(1); startResolve(); await flush(1000); expect(map.n()).toBe(0); expect(vi.getTimerCount()).toBe(0); expect(layers.length).toBeLessThanOrEqual(2);
  });
  it('3 close during loading / during the reveal: nothing lands afterwards', async () => {
    shapeImpl = (l, i) => ok(300, i); const f = mk(); f.open(mkJourney('A')); await flush(50); f.close(); await flush(2000); expect(reveal.start).not.toHaveBeenCalled(); expect(layers.length).toBe(0);
    f.open(mkJourney('A')); await flush(900); expect(reveal.start).toHaveBeenCalledTimes(1); f.close(); startResolve?.(); await flush(2000); expect(layers.length).toBeLessThanOrEqual(1); expect(map.n()).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('3 re-open the same journey after close replays and works', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(165); f.close(); f.open(mkJourney('A')); await flush(165); expect(reveal.start).toHaveBeenCalledTimes(2);
  });
  it('1 a user gesture during the zoom skips the animation: layers at once, no reveal.start', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(50); map.emit('movestart', { originalEvent: {} }); await flush(200);
    expect(reveal.start).not.toHaveBeenCalled(); expect(layers.length).toBe(1); expect(map.n()).toBe(0);
  });
  it('a throwing fitCamera still reveals', async () => {
    const f = mk({ fitCamera: async () => { throw new Error('cam'); } }); f.open(mkJourney('A')); await flush(700); expect(reveal.start).toHaveBeenCalled();
  });
  it('4 walk-only journeys all have id w: a new trip key replays, the same key does not, and close() before a new trip also replays', async () => {
    const f = mk(); f.open(mkJourney('w', 1), 'a>b'); await flush(165); startResolve(); await flush(5);
    await f.open(mkJourney('w', 1), 'a>b'); expect(reveal.start).toHaveBeenCalledTimes(1); // same trip: no replay
    f.open(mkJourney('w', 1), 'c>d'); await flush(165); expect(reveal.start).toHaveBeenCalledTimes(2); // other trip, same id: replays
    f.update(mkJourney('w', 1, { color: '#f0f' })); expect(reveal.start).toHaveBeenCalledTimes(2); // update keeps the current key
    startResolve(); await flush(5); f.close(); f.open(mkJourney('w', 1), 'c>d'); await flush(165); expect(reveal.start).toHaveBeenCalledTimes(3);
  });
  it('setShape: a re-routed walk after the reveal cross-fades once, never replays; the same shape again is ignored', async () => {
    const f = mk(); f.open(mkJourney('A')); await flush(165); startResolve(); await flush(5);
    const walk = [[0, 0], [0, 0.4], [0.5, 0.5], [1, 0]]; f.setShape(0, walk); await flush(5);
    expect(log.filter((x) => x.startsWith('xfade'))).toEqual(['xfade:1']); expect(layers.at(-1).lines[0].coords).toBe(walk);
    f.setShape(0, walk.map((p) => [...p])); await flush(5); expect(reveal.crossfade).toHaveBeenCalledTimes(1); expect(reveal.start).toHaveBeenCalledTimes(1);
  });
  it('setShape during the reveal waits for the handover; before the open it is ignored', async () => {
    const f = mk(); f.setShape(0, [[0, 0], [1, 1]]); expect(layers.length).toBe(0);
    f.open(mkJourney('A')); await flush(165); f.setShape(0, [[0, 0], [0, 1], [1, 1]]); await flush(50); expect(layers.length).toBe(0);
    startResolve(); await flush(5); expect(log).toContain('xfade:1');
  });
});
