// #243: Renfe on-trip progress follows the shapes.json track, so C6 (stations 4-8 km apart, track up to ~1.9 km off the chords) never reads off-line.
import { describe, it, expect } from 'vitest';
import { advanceTrip, INITIAL_TRIP } from './tripProgress';
import { legStopXY, warmRenfeTrack } from './journeyOverlay';
import shapes from '../../data/renfe/shapes.json';
import { sliceBusShape } from './busShape';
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
const BOARD = 1; const RIDE = 2; const WALK2 = 3;
const T0 = 5000000;
const play = (samples, j = journey) => samples.reduce((a, [t, p]) => {
  const s = advanceTrip(a.s, j, { nowMin: AT + t / 60, wallMs: T0 + t * 1000, fix: { position: p, accuracy: 5, fixAtMs: T0 + t * 1000 } });
  return { s, cur: [...a.cur, s.cur], far: [...a.far, s.cur === RIDE ? s.far : -1] };
}, { s: INITIAL_TRIP, cur: [], far: [] });
const every = (from, to, where) => Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, i) => [from + 5 * i, where(from + 5 * i)]);

// the real 40_C6 track Nord to Castello, read without touching the track cache
const raw = sliceBusShape(['40_C6', '40_C6_INV'].map((k) => shapes[k].coords), XY, 250);
const dense = raw.flatMap((a, i) => (i ? Array.from({ length: 20 }, (_, u) => a.map((v, d) => raw[i - 1][d] + (v - raw[i - 1][d]) * ((u + 1) / 20))) : [a]));
const per = Math.max(1, Math.floor(dense.length / 600));
const samples = [...every(0, 600, () => XY[0]), ...dense.filter((_, i) => i % per === 0).map((p, i) => [605 + 5 * i, p])];
const all = [...samples, ...every(samples.at(-1)[0] + 5, samples.at(-1)[0] + 300, () => XY.at(-1))];
const ridden = samples.filter(([t]) => t > 600).map(([, p]) => p);
const offLine = (stops) => ridden.filter((p) => lineIndex(stops, p, 'renfe', 0) === null).length;

describe('advanceTrip: Renfe C6 along its shapes.json track (#243)', () => {
  it('reads off-line on the chords before the track is warmed (negative control)', () => {
    expect(legStopXY(ride).track).toBeUndefined();
    expect(offLine(legStopXY(ride))).toBeGreaterThan(0);
  });

  it('boards at Nord, alights at Castello and stays on the line once the trip warmed the track, without the map', async () => {
    await warmRenfeTrack(ride); // what useLiveJourney does; resolveLegShape is never called
    const stops = legStopXY(ride);
    expect(stops.track).toBeDefined();
    expect(offLine(stops)).toBe(0);
    expect(Math.max(...ridden.map((p) => Math.min(...projections(stops, p).map((c) => c.dist))))).toBeLessThan(60);
    const { cur, far } = play(all);
    expect(cur).toContain(BOARD);
    const ridePart = far.filter((f, i) => cur[i] === RIDE && f >= 0);
    expect(ridePart[0]).toBeLessThan(1); // boarded at Nord (stop 0)
    expect(Math.max(...ridePart)).toBeGreaterThan(STOPS.length - 2); // reached Castello (the last stop)
    expect(cur.at(-1)).toBeGreaterThanOrEqual(WALK2);
  });

  it('falls back to the chords when no shape fits the line', async () => {
    const other = { ...ride, lines: ['C99'], departures: [{ ...ride.departures[0], line: 'C99' }] };
    await warmRenfeTrack(other);
    expect(legStopXY(other).track).toBeUndefined();
  });

  it('keeps the track keyed by line: another line over the same stops has none', async () => {
    const c1 = { ...ride, lines: ['C1'], departures: [{ ...ride.departures[0], line: 'C1' }] };
    expect(legStopXY(c1).track).toBeUndefined();
  });

  it('indexes the track by stopIds when a stop is unknown', async () => {
    const withGap = { ...ride, stopIds: [...STOPS.slice(0, 3), '99999', ...STOPS.slice(3)], stopOffsets: [...OFFSETS.slice(0, 3), 24, ...OFFSETS.slice(3)] };
    await warmRenfeTrack(withGap);
    const { track } = legStopXY(withGap);
    expect(track.map((v) => v.index).filter(Number.isInteger)).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
    expect(track.every((v, i) => !i || v.index >= track[i - 1].index)).toBe(true);
  });
});
