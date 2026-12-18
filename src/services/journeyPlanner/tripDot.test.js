import { describe, it, expect } from 'vitest';
import { tripDot, timetableIndex, offsetAt, lineIndex, isGoodFix } from './tripDot';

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
  it('shows no dot at a boarding stop without coordinates', () => expect(dot({ kind: 'board' }, { ...leg, from: { coordinates: null } })).toBeNull());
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
  it('MetroBus legs share the bus tolerance', () => {
    expect(dot({ position: [0.01, 0.0015] }, { ...leg, mode: 'metrobus' }).weak).toBe(false);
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

describe('shared with the trip steps', () => {
  it('offsetAt is the inverse of timetableIndex, and clamps', () => {
    expect(offsetAt(leg, 0.5)).toBe(1);
    expect(offsetAt(leg, 1.5)).toBe(3);
    expect(offsetAt(leg, -1)).toBe(0);
    expect(offsetAt(leg, 9)).toBe(4);
    expect(offsetAt({ ...leg, stopOffsets: undefined }, 1)).toBe(2); // evenly spaced
  });
  it('isGoodFix: real, fresh (25 s) and accurate (65 m); no accuracy is fine', () => {
    expect(isGoodFix({ fixAtMs: 99000, accuracy: 10 }, 100000)).toBe(true);
    expect(isGoodFix({ fixAtMs: 99000 }, 100000)).toBe(true);
    expect(isGoodFix({ fixAtMs: 74000, accuracy: 10 }, 100000)).toBe(false);
    expect(isGoodFix({ fixAtMs: 99000, accuracy: 66 }, 100000)).toBe(false);
    expect(isGoodFix({ fixAtMs: null, accuracy: 10 }, 100000)).toBe(false);
  });
  it('lineIndex: off the line is null; `within` limits the segments to those near the anchor', () => {
    expect(lineIndex(XY, [0.01, 0.01], 'metro', 0)).toBeNull(); // 1.1 km off
    expect(lineIndex(XY, [0.015, 0.0005], 'metro', 0)).toBeCloseTo(1.5, 2); // 55 m beside the second segment
    expect(lineIndex(XY, [0.015, 0.0005], 'metro', 0, 2)).toBeCloseTo(1.5, 2);
    expect(lineIndex(XY, [0.015, 0.0005], 'metro', 0, 0.2)).toBeNull(); // nothing that close to the anchor
  });
  it('lineIndex: a Renfe line, like a bus, is drawn through stations far apart, so it tolerates a chord 230 m off (#238)', () => {
    expect(lineIndex(XY, [0.015, 0.0021], 'metro', 0)).toBeNull();
    expect(lineIndex(XY, [0.015, 0.0021], 'renfe', 0)).toBeCloseTo(1.5, 2);
  });
});
