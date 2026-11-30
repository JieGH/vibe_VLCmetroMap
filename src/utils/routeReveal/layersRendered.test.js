// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { layersRendered } from './layersRendered';

vi.mock('../journeyMapLayers', () => ({ JOURNEY_SOURCE: 'src' }));

const mkMap = () => { const L = {}; return { L, on: (t, f) => (L[t] ??= new Set()).add(f), once(t, f) { this.on(t, f); }, off: (t, f) => L[t]?.delete(f), emit: (t, e) => [...(L[t] ?? [])].forEach((f) => f(e)), n: () => Object.values(L).reduce((a, s) => a + s.size, 0) }; };
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('layersRendered', () => {
  it('resolves two frames after the first render that follows the loaded journey source, and leaves nothing behind', async () => {
    const map = mkMap(); const waits = new Set(); let done = false;
    layersRendered(map, waits).then(() => { done = true; });
    map.emit('sourcedata', { sourceId: 'other', isSourceLoaded: true });
    map.emit('sourcedata', { sourceId: 'src', isSourceLoaded: true });
    map.emit('render');
    await vi.advanceTimersByTimeAsync(5);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(40);
    expect(done).toBe(true);
    expect(map.n()).toBe(0); expect(waits.size).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('gives up after the safety net, and a cancel from the waits set resolves it at once', async () => {
    const map = mkMap(); const waits = new Set(); let n = 0;
    layersRendered(map, waits, 1500).then(() => { n++; });
    await vi.advanceTimersByTimeAsync(1500);
    expect(n).toBe(1); expect(map.n()).toBe(0);
    layersRendered(map, waits).then(() => { n++; });
    [...waits].forEach((stop) => stop());
    await vi.advanceTimersByTimeAsync(0);
    expect(n).toBe(2); expect(map.n()).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
});
