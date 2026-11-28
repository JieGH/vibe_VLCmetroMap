import { describe, it, expect } from 'vitest';
import { measuredPace, walkTo, DETOUR } from './walkPace';
import { getDistance } from '../../utils/geoUtils';

const START = [-0.3437, 39.4676];
const M_PER_DEG_LAT = 111195;
// Fixes every `everyS` seconds walking north at `mps`.
const walk = (mps, seconds, everyS = 4) => {
  const out = [];
  for (let s = 0; s <= seconds; s += everyS) out.push({ coordinates: [START[0], START[1] + (mps * s) / M_PER_DEG_LAT], at: 1_000_000 + s * 1000 });
  return out;
};

describe('measuredPace', () => {
  it('uses 1.25 m/s until the walk has been steady for 30 s', () => {
    expect(measuredPace([])).toBe(1.25);
    expect(measuredPace(walk(1.6, 24))).toBe(1.25);
  });

  it('uses the measured pace after 30 s of steady walking', () => {
    expect(measuredPace(walk(1.6, 32))).toBeCloseTo(1.6, 1);
  });

  it('clamps to 0.8 to 2.0 m/s', () => {
    expect(measuredPace(walk(2.8, 40))).toBe(2.0);
    expect(measuredPace(walk(0.6, 60, 10))).toBe(0.8);
  });

  it('restarts the steady run after standing still or a GPS jump', () => {
    const before = walk(1.6, 40);
    const stop = { coordinates: before.at(-1).coordinates, at: before.at(-1).at + 20000 }; // 20 s, no movement
    const after = [...before, stop, { coordinates: [START[0], START[1] + 0.0004], at: stop.at + 4000 }];
    expect(measuredPace(after)).toBe(1.25);
  });
});

describe('walkTo', () => {
  it('is straight line x 1.3 at the pace, plus platform time', () => {
    const to = [START[0], START[1] + 200 / M_PER_DEG_LAT];
    const straight = getDistance(START, to);
    const w = walkTo(START, to, 1.25, 2);
    expect(w.metres).toBe(Math.round(straight * DETOUR));
    expect(w.minutes).toBe(Math.ceil(w.metres / 1.25 / 60) + 2);
    expect(walkTo(START, to, 2, 0).minutes).toBeLessThan(walkTo(START, to, 0.8, 0).minutes);
  });
});
