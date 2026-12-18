// #238: a Renfe Ride Leg is tracked like a Metro leg: boarding and alighting come from the User Location along the line through its stations.
import { describe, it, expect } from 'vitest';
import { advanceTrip, INITIAL_TRIP } from './tripProgress';
import { legStopXY } from './journeyOverlay';
import { getDistance } from '../../utils/geoUtils';

const AT = 600;
const STOPS = ['65000', '64203', '64202', '64201', '64210', '64200']; // C1: Nord, Alfafar, Massanassa, Catarroja, Albal, Silla
const OFFSETS = [0, 6, 8, 12, 14, 18];
const stub = { type: 'ride', mode: 'renfe', stopIds: STOPS, from: {}, to: {} };
const XY = legStopXY(stub);
const place = (id, c) => ({ id, name: id, coordinates: c });
const ride = {
  type: 'ride', mode: 'renfe', lines: ['C1'], headsign: 'Silla', stopIds: STOPS, stopOffsets: OFFSETS, stopNames: STOPS,
  from: place('65000', XY[0]), to: place('64200', XY.at(-1)), departMin: AT + 10, arriveMin: AT + 28, stopsCount: STOPS.length,
  departures: [{ atMin: AT + 10, live: false, line: 'C1', headsign: 'Silla', number: '10001' }],
};
const origin = [XY[0][0] - 0.004, XY[0][1]];
const journey = {
  id: 'j', departMin: AT, arriveMin: AT + 32,
  legs: [
    { type: 'walk', from: place('o', origin), to: place('65000', XY[0]), departMin: AT, arriveMin: AT + 5 },
    ride,
    { type: 'walk', from: place('64200', XY.at(-1)), to: place('d', XY.at(-1)), departMin: AT + 28, arriveMin: AT + 32 },
  ],
};
const CUM = XY.reduce((a, c, i) => [...a, i ? a[i - 1] + getDistance(XY[i - 1], c) : 0], []);
const atM = (m) => {
  const k = Math.min(CUM.length - 2, CUM.findLastIndex((c) => c <= Math.max(0, m)));
  const f = Math.min(1, (Math.max(0, m) - CUM[k]) / (CUM[k + 1] - CUM[k]));
  return XY[k].map((v, d) => v + (XY[k + 1][d] - v) * f);
};
const TOTAL = CUM.at(-1);
const T0 = 5000000;
const play = (samples, state = INITIAL_TRIP) => samples.reduce((a, [t, p]) => {
  const s = advanceTrip(a.s, journey, { nowMin: AT + t / 60, wallMs: T0 + t * 1000, fix: { position: p, accuracy: 5, fixAtMs: T0 + t * 1000 } });
  return { s, cur: [...a.cur, s.cur] };
}, { s: state, cur: [] });
const every = (from, to, where) => Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, i) => [from + 5 * i, where(from + 5 * i)]);
const WALK1 = 0; const BOARD = 1; const RIDE = 2; const WALK2 = 3;

describe('advanceTrip: a Renfe Ride Leg (#238)', () => {
  it('boards on motion along the line, alights at the get-off station, then arrives', () => {
    // standing at Nord until 11 min, then along the whole line in its 18 min
    const ridden = every(0, 1900, (t) => (t < 660 ? XY[0] : atM((TOTAL / 1080) * (t - 660))));
    const { s, cur } = play(ridden);
    const first = (step) => cur.indexOf(step);
    expect(first(BOARD)).toBeGreaterThanOrEqual(0);
    expect(first(RIDE)).toBeGreaterThan(first(BOARD));
    expect(ridden[first(RIDE)][0]).toBeLessThan(700); // boarded when it left Nord, not at the clock
    expect(first(WALK2)).toBeGreaterThan(first(RIDE));
    expect(ridden[first(WALK2)][0]).toBeGreaterThanOrEqual(1700); // alighted as the train reached Silla (at 1740), not at the clock arrival (1680)
    expect(s.cur).toBeGreaterThanOrEqual(WALK2);
  });
});
