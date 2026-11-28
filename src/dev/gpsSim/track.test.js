import { describe, it, expect } from 'vitest';
import { trackFromJourney, moveBy } from './track';
import { getDistance } from '../../utils/geoUtils';

const A = [-0.35, 39.46];
const B = moveBy(A, 150, 0); // 150 m east
const C = moveBy(B, 0, 600); // the next stop, 600 m north
const place = (coordinates) => ({ coordinates });
const walk = { type: 'walk', from: place(A), to: place(B), platformMin: 0 };
const ride = { type: 'ride', mode: 'metro', from: place(B), to: place(C), stopIds: ['1', '2', '3'], stopOffsets: [0, 2, 4], departMin: 110, arriveMin: 114, departures: [{ atMin: 110 }, { atMin: 120 }] };
const journey = { leaveMin: 100, legs: [walk, ride] };

describe('trackFromJourney', () => {
  it('walks the straight line at the pace, then dwells at the stop until the departure', () => {
    const t = trackFromJourney(journey); // 150 m at 1.25 m/s = 2 min
    expect(t(99).coordinates).toEqual(A); // not left yet
    expect(getDistance(t(101).coordinates, A)).toBeCloseTo(75, -1);
    expect(getDistance(t(102).coordinates, B)).toBeLessThan(1);
    expect(getDistance(t(108).coordinates, B)).toBeLessThan(1); // waiting
  });

  it('rides stop to stop on the offsets and stays at the end', () => {
    const t = trackFromJourney(journey, { stopCoords: (mode, id) => (id === '2' ? moveBy(B, 0, 100) : null) });
    expect(getDistance(t(112).coordinates, moveBy(B, 0, 100))).toBeLessThan(1);
    expect(getDistance(t(113).coordinates, moveBy(B, 0, 350))).toBeLessThan(1); // halfway to the last stop
    expect(getDistance(t(500).coordinates, C)).toBeLessThan(1);
    expect(t.endMin).toBe(114);
  });

  it('takes the next departure when it reaches the stop late', () => {
    const t = trackFromJourney(journey, { startDelayMin: 12 });
    expect(getDistance(t(115).coordinates, B)).toBeLessThan(1); // the 110 has gone: waits for the 120
    expect(t.endMin).toBe(124);
  });

  it('returns null inside a gap and recovers after it', () => {
    const t = trackFromJourney(journey, { gapMin: [[101, 103]] });
    expect(t(101)).toBeNull();
    expect(t(102.9)).toBeNull();
    expect(t(103)).not.toBeNull();
  });

  it('jitter is deterministic, bounded and reports the accuracy', () => {
    const a = trackFromJourney(journey, { jitterM: 25, accuracyM: 40 });
    const b = trackFromJourney(journey, { jitterM: 25, accuracyM: 40 });
    const clean = trackFromJourney(journey);
    expect(a(105.5)).toEqual(b(105.5));
    expect(a(105.5).accuracy).toBe(40);
    expect(trackFromJourney(journey, { jitterM: 25, seed: 2 })(105.5).coordinates).not.toEqual(a(105.5).coordinates);
    for (let m = 100; m < 114; m += 0.5) expect(getDistance(a(m).coordinates, clean(m).coordinates)).toBeLessThanOrEqual(25.01);
  });

  it('wrong way: walks away from the stop first, so it arrives later', () => {
    const t = trackFromJourney(journey, { wrongWayMin: 1 });
    expect(getDistance(t(101).coordinates, B)).toBeGreaterThan(getDistance(A, B)); // farther than at the start
    expect(getDistance(t(102).coordinates, B)).toBeGreaterThan(20); // the direct walk would be there by now
    expect(getDistance(t(104.1).coordinates, B)).toBeLessThan(1); // 1 min out, 3 min back
  });
});
