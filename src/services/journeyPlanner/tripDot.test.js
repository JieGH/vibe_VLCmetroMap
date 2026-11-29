import { describe, it, expect } from 'vitest';
import { tripDot, timetableIndex } from './tripDot';

const XY = [[0, 0], [0.01, 0], [0.02, 0]]; // about 1.1 km apart on the equator
const leg = { mode: 'metro', stopIds: ['a', 'b', 'c'], stopNames: ['A', 'B', 'C'], departMin: 100, arriveMin: 104, stopOffsets: [0, 2, 4], from: { coordinates: XY[0] }, to: { coordinates: XY[2] } };
const base = { kind: 'ride', nowMin: 101, wallMs: 100000, position: XY[1], accuracy: 10, fixAtMs: 99000, stopXY: XY };
const dot = (o, l = leg) => tripDot(l, { ...base, ...o });

describe('tripDot', () => {
  it('interpolates the timetable index and clamps it', () => {
    expect(timetableIndex(leg, 101)).toBe(0.5);
    expect(timetableIndex(leg, 90)).toBe(0);
    expect(timetableIndex(leg, 200)).toBe(2);
  });
  it('sits on a stop, steady', () => expect(dot({})).toEqual({ index: 1, weak: false }));
  it('sits half way between two stops', () => expect(dot({ position: [0.005, 0] }).index).toBeCloseTo(0.5, 2));
  it('is weak and on the timetable when the fix is old, inaccurate or missing', () => {
    expect(dot({ fixAtMs: 70000 })).toEqual({ index: 0.5, weak: true });
    expect(dot({ accuracy: 80 })).toEqual({ index: 0.5, weak: true });
    expect(dot({ fixAtMs: null })).toEqual({ index: 0.5, weak: true });
    expect(dot({ accuracy: null }).weak).toBe(false); // no accuracy on a fresh fix is good
  });
  it('uses the timetable, breathing, when far off the line (bus tolerance is looser)', () => {
    expect(dot({ position: [0.01, 0.0015] })).toEqual({ index: 0.5, weak: true }); // 167 m
    expect(dot({ position: [0.01, 0.0015] }, { ...leg, mode: 'bus' }).weak).toBe(false);
  });
  it('keeps indices when a stop has no coordinates', () => {
    expect(dot({ position: [0.015, 0], stopXY: [XY[0], null, XY[2]] }).index).toBeCloseTo(1.5, 2);
  });
  it('picks the segment nearest the timetable on a self-overlapping line', () => {
    const loop = { ...leg, stopIds: ['a', 'b', 'c', 'd'], stopNames: ['A', 'B', 'C', 'D'], stopOffsets: [0, 1, 2, 3], arriveMin: 103 };
    const xy = [[0, 0], [0.01, 0], [0.01, 0.0005], [0, 0.0005]]; // the way back runs 55 m beside the way out
    expect(dot({ stopXY: xy, position: [0.005, 0.00025], nowMin: 102.6 }, loop).index).toBeGreaterThan(2);
    expect(dot({ stopXY: xy, position: [0.005, 0.00025], nowMin: 100.4 }, loop).index).toBeLessThan(1);
  });
  it('board: dot on the first stop only when near the boarding stop, weak with a weak fix', () => {
    expect(dot({ kind: 'board', position: [0.001, 0] })).toEqual({ index: 0, weak: false });
    expect(dot({ kind: 'board', position: [0.001, 0], accuracy: 200 })).toEqual({ index: 0, weak: true });
    expect(dot({ kind: 'board', position: [0.005, 0] })).toBeNull();
    expect(dot({ kind: 'board', position: null })).toBeNull();
  });
});
