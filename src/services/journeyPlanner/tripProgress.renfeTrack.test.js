// #243: Renfe on-trip progress follows the shapes.json track, so C6 (stations 4-8 km apart, track up to ~1.9 km off the chords) never reads off-line.
import { describe, it, expect } from 'vitest';
import { advanceTrip, INITIAL_TRIP } from './tripProgress';
import { legStopXY, resolveLegShape } from './journeyOverlay';
import { getDistance } from '../../utils/geoUtils';
import { lineIndex, projections } from './tripDot';

const AT = 600;
const STOPS = ['65000', '65008', '65200', '65205', '65206', '65207', '65209', '65300']; // C6: Nord ... Castello
const OFFSETS = [0, 12, 20, 29, 36, 42, 48, 54];
const stub = { type: 'ride', mode: 'renfe', stopIds: STOPS, from: {}, to: {} };
const XY = legStopXY(stub);
const place = (id, c) => ({ id, name: id, coordinates: c });
const ride = {
  type: 'ride', mode: 'renfe', lines: ['C6'], headsign: 'Castelló', stopIds: STOPS, stopOffsets: OFFSETS, stopNames: STOPS,
  from: place('65000', XY[0]), to: place('65300', XY.at(-1)), departMin: AT + 10, arriveMin: AT + 64, stopsCount: STOPS.length,
  departures: [{ atMin: AT + 10, live: false, line: 'C6', headsign: 'Castelló', number: '10001' }],
};
const journey = {
  id: 'j', departMin: AT, arriveMin: AT + 68,
  legs: [
    { type: 'walk', from: place('o', [XY[0][0] - 0.004, XY[0][1]]), to: place('65000', XY[0]), departMin: AT, arriveMin: AT + 5 },
    ride,
    { type: 'walk', from: place('65300', XY.at(-1)), to: place('d', XY.at(-1)), departMin: AT + 64, arriveMin: AT + 68 },
  ],
};
const T0 = 5000000;
const play = (samples) => samples.reduce((a, [t, p]) => {
  const s = advanceTrip(a.s, journey, { nowMin: AT + t / 60, wallMs: T0 + t * 1000, fix: { position: p, accuracy: 5, fixAtMs: T0 + t * 1000 } });
  return { s, cur: [...a.cur, s.cur] };
}, { s: INITIAL_TRIP, cur: [] });
const every = (from, to, where) => Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, i) => [from + 5 * i, where(from + 5 * i)]);
const BOARD = 1; const RIDE = 2; const WALK2 = 3;

describe('advanceTrip: Renfe C6 along its shapes.json track (#243)', () => {
  it('boards at Nord, alights at Castello and never goes off the line, though the track strays from the chords', async () => {
    const track = await resolveLegShape(ride); // the real 40_C6 track, Nord to Castello
    expect(track).not.toBeNull();
    const dense = track.flatMap((a, i) => (i ? Array.from({ length: 20 }, (_, u) => a.map((v, d) => track[i - 1][d] + (v - track[i - 1][d]) * ((u + 1) / 20))) : [a]));
    const per = Math.max(1, Math.floor(dense.length / 600));
    const samples = [...every(0, 600, () => XY[0]), ...dense.filter((_, i) => i % per === 0).map((p, i) => [605 + 5 * i, p])];
    const last = samples.at(-1);
    const ridden = samples.filter(([t]) => t > 600).map(([, p]) => p);
    const stops = legStopXY(ride);
    expect(ridden.every((p) => lineIndex(stops, p, 'renfe', 0) !== null)).toBe(true);
    const off = Math.max(...ridden.map((p) => Math.min(...projections(stops, p).map((c) => c.dist))));
    expect(off).toBeLessThan(60);
    const { cur } = play([...samples, ...every(last[0] + 5, last[0] + 300, () => XY.at(-1))]);
    expect(cur).toContain(BOARD);
    expect(cur).toContain(RIDE);
    expect(cur.at(-1)).toBeGreaterThanOrEqual(WALK2);
  });
});
