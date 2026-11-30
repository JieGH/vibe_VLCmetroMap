import { describe, it, expect } from 'vitest';
import { clamp, ease, easeOut, easeInv, dotReach, metres, cleanCoords, cumulative, segIndex, pointAt, sliceAt, nearestAlong } from './revealMath.js';

const line = [[0, 0], [0.001, 0], [0.001, 0.001]];
describe('revealMath', () => {
  it('ease is monotone, hits 0 and 1, and easeInv inverts it', () => {
    let prev = -1;
    for (let i = 0; i <= 100; i++) { const v = ease(i / 100); expect(v).toBeGreaterThanOrEqual(prev); prev = v; expect(easeInv(v)).toBeCloseTo(i / 100, 6); }
    expect([ease(0), ease(1), ease(-1), ease(2), easeOut(0), easeOut(1)]).toEqual([0, 1, 0, 1, 0, 1]);
  });
  it('dotReach: a dot at fraction f of the line is reached when ease(u) = f', () => {
    expect(dotReach(0, 100)).toBe(0); expect(dotReach(100, 100)).toBe(1); expect(dotReach(50, 100)).toBeCloseTo(0.5, 6);
    expect(ease(dotReach(30, 100))).toBeCloseTo(0.3, 6); expect(dotReach(5, 0)).toBe(0);
  });
  it('cumulative / pointAt / sliceAt', () => {
    const cum = cumulative(line); const L = cum[2];
    expect(cum[0]).toBe(0); expect(L).toBeCloseTo(metres(line[0], line[1]) + metres(line[1], line[2]), 6);
    expect(pointAt(line, cum, 0)).toEqual([0, 0]); expect(pointAt(line, cum, L)).toEqual([0.001, 0.001]);
    expect(pointAt(line, cum, -5)).toEqual([0, 0]); expect(pointAt(line, cum, L * 9)).toEqual([0.001, 0.001]);
    const mid = pointAt(line, cum, cum[1] / 2); expect(mid[0]).toBeCloseTo(0.0005, 9);
    const s = sliceAt(line, cum, cum[1] / 2, cum[1] + 10);
    expect(s[0][0]).toBeCloseTo(0.0005, 9); expect(s).toContainEqual([0.001, 0]); expect(s.length).toBe(3);
    expect(sliceAt(line, cum, 5, 5)).toEqual([]); expect(sliceAt(line, cum, 9, 2)).toEqual([]); expect(sliceAt([[1, 1]], [0], 0, 1)).toEqual([]);
  });
  it('segIndex handles one segment and exact vertex distances', () => {
    expect(segIndex([0, 10], 5)).toBe(0); expect(segIndex([0, 10, 20], 10)).toBe(1); expect(segIndex([0, 10, 20], 99)).toBe(1);
  });
  it('cleanCoords drops NaN, empties, malformed points and consecutive duplicates', () => {
    expect(cleanCoords([[1, 1], [1, 1], [NaN, 2], [2, Infinity], null, [3], [2, 2], 'x', [2, 2], [3, 3]])).toEqual([[1, 1], [2, 2], [3, 3]]);
    expect(cleanCoords(null)).toEqual([]); expect(cleanCoords([])).toEqual([]); expect(cleanCoords([[0, 0], [0, 0]])).toEqual([[0, 0]]);
  });
  it('zero-length line has cum [0, 0] and no slice', () => {
    const cum = cumulative([[1, 1], [1, 1]]); expect(cum).toEqual([0, 0]); expect(sliceAt([[1, 1], [1, 1]], cum, 0, 1)).toEqual([]);
  });
  it('2000+ points stay monotone and fast', () => {
    const pts = Array.from({ length: 5000 }, (_, i) => [i * 1e-5, Math.sin(i / 50) * 1e-4]); const cum = cumulative(pts);
    for (let i = 1; i < cum.length; i++) expect(cum[i]).toBeGreaterThanOrEqual(cum[i - 1]);
    const t = performance.now(); for (let i = 0; i < 1000; i++) sliceAt(pts, cum, 0, cum[4999] * (i / 1000)); expect(performance.now() - t).toBeLessThan(2000);
  });
  it('nearestAlong keeps stops of a line that revisits itself in order (forward only)', () => {
    const out = [[0, 0], [0.01, 0], [0.01, 0.01], [0.01, 0], [0, 0]]; const cum = cumulative(out); const p = [0.005, 0];
    const first = nearestAlong(out, cum, p); const second = nearestAlong(out, cum, p, cum[4] / 2);
    expect(first).toBeLessThan(cum[4] * 0.2); expect(second).toBeGreaterThan(cum[4] * 0.8);
    expect(nearestAlong(out, cum, p, cum[4] + 1)).toBeNull();
  });
  it('clamp', () => { expect(clamp(5)).toBe(1); expect(clamp(-1)).toBe(0); expect(clamp(5, 2, 3)).toBe(3); });
});
