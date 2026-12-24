import { describe, it, expect } from 'vitest';
import { advanceTrip, tripView, tripOf, stepsOf, INITIAL_TRIP } from './tripProgress';
import { currentStopIndex, offsetAt, projections } from './tripDot';
import { NEAR_STOP_M } from './walkPace';
import { legStopXY } from './journeyOverlay';
import { liveJourney } from './liveJourney';
import { getDistance } from '../../utils/geoUtils';
import { SAMPLE_JOURNEY_PLAN } from './sampleJourneyPlan';

const AT = SAMPLE_JOURNEY_PLAN.plannedAtMin;
const bus = SAMPLE_JOURNEY_PLAN.journeys[1]; // walk, ride (AT+7 to AT+23, 13 stops, 2936 m: stops 209, 212, 260, 241, 232, 163, 229, 207, 215, 322, 427, 219 m apart), walk (to AT+30)
const ride = bus.legs[1];
const XY = legStopXY(ride);
const M_PER_DEG_LAT = 111195;
const north = ([lng, lat], m) => [lng, lat + m / M_PER_DEG_LAT];
const kinds = (j, s) => tripView(s, j).steps.map((x) => `${x.kind}:${x.status}`);

// Metres along the line from the boarding stop, measured here with plain geometry: the position of a vehicle that has driven that far.
const CUM = XY.reduce((a, c, i) => [...a, i ? a[i - 1] + getDistance(XY[i - 1], c) : 0], []);
const TOTAL = CUM.at(-1);
const atM = (m) => {
  const k = Math.min(CUM.length - 2, CUM.findLastIndex((c) => c <= Math.max(0, m)));
  const f = Math.min(1, (Math.max(0, m) - CUM[k]) / (CUM[k + 1] - CUM[k]));
  return XY[k].map((v, d) => v + (XY[k + 1][d] - v) * f);
};

const T0 = 5000000; // wall ms at the plan time
const when = (t) => ({ nowMin: AT + t / 60, wallMs: T0 + t * 1000 }); // t: seconds after the plan time
const fixAt = (t, position, accuracy = 5) => ({ ...when(t), fix: { position, accuracy, fixAtMs: T0 + t * 1000 } });
/** Plays [seconds, position] fixes from `state`: the final state and the current step after each. */
const play = (samples, { state = INITIAL_TRIP, journey = bus, accuracy = 5 } = {}) => samples.reduce((a, [t, p]) => {
  const s = advanceTrip(a.s, journey, fixAt(t, p, accuracy));
  return { s, cur: [...a.cur, s.cur] };
}, { s: state, cur: [] });
/** One fix every 5 s from `from` to `to` seconds, the position by `where(t)`. */
const every = (from, to, where) => Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, i) => [from + 5 * i, where(from + 5 * i)]);
const stand = (from, to, p) => every(from, to, () => p);
/** Standing at the stop until `leaves`, then driving along the line at `mps`. */
const rides = (leaves, mps = 4) => (t) => (t < leaves ? XY[0] : atM(mps * (t - leaves)));
/** Standing at the stop until `leaves`, then on the timetable: one stop every 80 s (16 min for 12 stops). */
const onTimetable = (leaves) => (t) => {
  const i = Math.min(12, Math.max(0, (t - leaves) / 80));
  const k = Math.min(11, Math.floor(i));
  return XY[k].map((v, d) => v + (XY[k + 1][d] - v) * (i - k));
};
const RIDE = 2; // step indexes of the bus Journey: walk 0, board 1, ride 2, walk 3
const WALK2 = 3;

describe('advanceTrip: the clock, when there is no good fix', () => {
  it('walk, Board, Ride, the final walk, then arrived', () => {
    const at = (t, fix = null) => kinds(bus, advanceTrip(INITIAL_TRIP, bus, { ...when(t), fix }));
    expect(at(0)).toEqual(['walk:current', 'board:next', 'ride:next', 'walk:next']);
    expect(at(7 * 60)).toEqual(['walk:done', 'board:done', 'ride:current', 'walk:next']);
    expect(at(23 * 60)).toEqual(['walk:done', 'board:done', 'ride:done', 'walk:current']);
    expect(tripView(advanceTrip(INITIAL_TRIP, bus, when(30 * 60)), bus).arrived).toBe(true);
  });
  it('an old fix (30 s), a poor one (80 m) and the plan origin (no fix time) count as no fix', () => {
    const where = north(XY[0], 400);
    const s = (fix) => advanceTrip(INITIAL_TRIP, bus, { ...when(8 * 60), fix }).cur;
    expect(s({ position: where, accuracy: 5, fixAtMs: T0 + 8 * 60000 - 30000 })).toBe(RIDE);
    expect(s({ position: where, accuracy: 80, fixAtMs: T0 + 8 * 60000 })).toBe(RIDE);
    expect(s({ position: where, accuracy: null, fixAtMs: null })).toBe(RIDE);
  });
  it('gives back the same state when nothing changed', () => {
    const s = advanceTrip(INITIAL_TRIP, bus, when(60));
    expect(advanceTrip(s, bus, when(61))).toBe(s);
  });
});

describe('advanceTrip: a Leg with no catchable departure (#331)', () => {
  const last = { ...bus, legs: bus.legs.map((l, i) => (i === 1 ? { ...l, noDeparture: true } : l)) };
  it('the clock boards it neither from the Walk nor from the Board', () => {
    expect(advanceTrip(INITIAL_TRIP, last, when(12 * 60)).cur).toBe(0);
    expect(play(stand(0, 12 * 60, XY[0]), { journey: last }).s.cur).toBe(1);
  });
  it('a user who rides the line is still on the Ride, from the Board and from the Walk', () => {
    expect(play(every(0, 160, rides(60)), { journey: last }).s.cur).toBe(RIDE);
    expect(play(every(0, 160, (t) => (t < 60 ? north(XY[0], 60) : atM(8 * (t - 60)))), { journey: last }).s.cur).toBe(RIDE);
  });
});

describe('advanceTrip: the walk to the boarding stop', () => {
  it('is done within 40 m of the stop, not 70 m away', () => {
    expect(play([[100, north(XY[0], NEAR_STOP_M - 5)]]).s.cur).toBe(1);
    expect(play([[100, north(XY[0], NEAR_STOP_M + 30)]]).s.cur).toBe(0);
  });
  it('a good fix 400 m from the stop when the bus leaves: still on the walk, the clock does not decide', () => {
    const r = play(stand(0, 10 * 60, north(XY[0], 400)));
    expect(new Set(r.cur)).toEqual(new Set([0]));
  });
});

describe('advanceTrip: boarding by motion', () => {
  it('the bus leaves 1.5 min early with the user on it: Ride within 40 s, on its own departure time', () => {
    const leaves = 5.5 * 60;
    const r = play(every(0, leaves + 60, rides(leaves)));
    expect(r.cur[0]).toBe(1); // at the stop
    expect(r.cur[every(0, leaves, rides(leaves)).length - 1]).toBe(1); // still waiting when it leaves
    expect(r.cur.at(-1)).toBe(RIDE);
    expect(Math.abs(r.s.dep - (AT + 5.5))).toBeLessThan(1); // not the planned AT+7
  });
  it('from the walk: a user who never reached the 40 m ring but rides the line is on the Ride', () => {
    const r = play(every(0, 160, (t) => (t < 60 ? north(XY[0], 60) : atM(8 * (t - 60)))));
    expect(r.s.cur).toBe(RIDE);
  });
  it('the step never goes back to the walk', () => {
    const r = play(every(0, 400, rides(330)));
    expect(r.cur).toEqual([...r.cur].sort((a, b) => a - b));
  });
  // Overruled by on-route boarding: a walker on the line boards halfway to the second stop (CUM[1] / 2 = 105 m), not before.
  it('a walker beside the line (1.4 m/s) does not board before halfway to the second stop', () => {
    expect(play(every(0, 70, (t) => north(atM(1.4 * t), 25))).s.cur).toBeLessThan(RIDE); // 98 m
  });
  it('a jogger on the line (2.5 m/s) does not board before halfway to the second stop', () => {
    expect(play(every(0, 40, (t) => atM(2.5 * t))).s.cur).toBeLessThan(RIDE); // 100 m
  });
  it('somebody going the other way (8 m/s towards the stop) does not board', () => {
    expect(play(every(0, 100, (t) => atM(1200 - 8 * t))).s.cur).toBeLessThan(RIDE);
  });
  it('a vehicle that leaves the line at 55 degrees (8 m/s) does not board: the gain is 0.57 of the distance moved', () => {
    const [ux, uy] = [(XY[1][0] - XY[0][0]) * 85000, (XY[1][1] - XY[0][1]) * M_PER_DEG_LAT]; // first segment in metres
    const len = Math.hypot(ux, uy);
    const [ex, ey] = [ux / len, uy / len]; // along, and 55 degrees off it (to the left)
    const drive = (t) => [XY[0][0] + (8 * t * (0.574 * ex - 0.819 * ey)) / 85000, XY[0][1] + (8 * t * (0.574 * ey + 0.819 * ex)) / M_PER_DEG_LAT];
    expect(play(every(0, 36, drive)).s.cur).toBeLessThan(RIDE);
  });
  it('one GPS spike 400 m up the line boards nobody', () => {
    const r = play(every(0, 120, (t) => (t === 60 ? atM(400) : XY[0])));
    expect(r.s.cur).toBe(1);
  });
  it('a fix that is not good (50 m off the line is fine, accuracy 90 m is not) does not count as motion', () => {
    expect(play(every(0, 120, rides(20)), { accuracy: 90 }).s.cur).toBeLessThan(RIDE);
  });
});

describe('advanceTrip: on-route boarding, halfway to the second stop of the Ride or further', () => {
  const board = { ...INITIAL_TRIP, cur: 1, held: { legIndex: 1, departMin: AT + 7 } }; // waiting at the stop, the bus not due
  const firstRide = (r) => r.cur.indexOf(RIDE) * 5;
  const metersOff = (p) => Math.min(...projections(XY, p).map((c) => c.dist));
  it('a walker (1.4 m/s) from the stop boards halfway to the second stop, not before', () => {
    const r = play(every(0, 300, (t) => atM(Math.max(0, 1.4 * (t - 20)))), { state: board });
    expect(firstRide(r)).toBeGreaterThanOrEqual(20 + CUM[1] / 2 / 1.4);
    expect(firstRide(r)).toBeLessThanOrEqual(20 + CUM[1] / 2 / 1.4 + 20);
  });
  it('the same from the walk step (never inside the 40 m ring, so no Board step first)', () => {
    const r = play(every(0, 300, (t) => north(atM(1.4 * t), 100 * Math.max(0, 1 - t / 70))));
    expect(r.cur[0]).toBe(0);
    expect(firstRide(r)).toBeGreaterThanOrEqual(CUM[1] / 2 / 1.4);
    expect(firstRide(r)).toBeLessThanOrEqual(CUM[1] / 1.4 + 20);
  });
  it('standing at stop 3 from the Board step boards: no speed needed, and the Ride does not end at once', () => {
    const r = play(every(0, 10, () => XY[2]), { state: board });
    expect(r.s.cur).toBe(RIDE);
    expect(r.s.dep).toBeCloseTo(AT + 10 / 60 - offsetAt(ride, 2), 5); // the arrival counts from where the user is
    const later = play(every(15, 120, () => XY[2]), { state: r.s });
    expect(later.cur.every((c) => c === RIDE)).toBe(true);
    expect(tripOf(later.s, bus)).toMatchObject({ kind: 'ride' });
    expect(later.s.dep).toBeCloseTo(AT + 2 - offsetAt(ride, 2), 0); // a user standing there moves the arrival with the fixes
  });
  it('heartbeats (the same place every 10 s) are enough, and a fix older than 25 s is not', () => {
    expect(play([[0, XY[2]], [10, XY[2]], [20, XY[2]]], { state: board }).s.cur).toBe(RIDE);
    const s = play([[0, XY[2]], [10, XY[2]], [20, XY[2]]], { state: board }).s;
    expect(s.cur).toBe(RIDE);
    const stale = { ...board, tick: AT + 40 / 60, fixes: [0, 10, 20].map((t) => ({ p: XY[2], at: T0 + t * 1000, min: AT })) }; // a state that has ticked (#330)
    expect(advanceTrip(stale, bus, when(46))).toBe(stale); // the latest is 26 s old
    expect(advanceTrip(stale, bus, when(45)).cur).toBe(RIDE);
  });
  it('not before 3 fixes spanning 8 s', () => {
    expect(play([[0, XY[2]], [10, XY[2]]], { state: board }).s.cur).toBe(1);
    expect(play([[0, XY[2]], [3, XY[2]], [6, XY[2]]], { state: board }).s.cur).toBe(1);
    expect(play([[0, XY[2]], [4, XY[2]], [8, XY[2]]], { state: board }).s.cur).toBe(RIDE);
  });
  it('one or two spikes on the line board nobody', () => {
    expect(play([...stand(0, 5, XY[0]), [10, XY[2]], [15, XY[0]], [20, XY[0]]], { state: board }).s.cur).toBe(1);
    expect(play([...stand(0, 5, XY[0]), [10, XY[2]], [15, XY[2]]], { state: board }).s.cur).toBe(1);
  });
  it('100 m beside the line does not board, 50 m does', () => {
    const [a, b] = [north(XY[2], 100), north(XY[2], 50)];
    expect(metersOff(a)).toBeGreaterThan(60);
    expect(metersOff(b)).toBeLessThan(60);
    expect(play(every(0, 60, () => a), { state: board }).s.cur).toBe(1);
    expect(play(every(0, 60, () => b), { state: board }).s.cur).toBe(RIDE);
  });
  it('poor fixes (90 m) do not board', () => {
    expect(play(every(0, 60, () => XY[2]), { state: board, accuracy: 90 }).s.cur).toBe(1);
  });
  it('walking back from stop 3 to the stop never boards, not even when the old fixes are still in the history', () => {
    const r = play(every(0, 360, (t) => atM(Math.max(0, CUM[2] - 1.4 * t))));
    expect(r.s.cur).toBe(1); // at the stop: Board
    expect(r.cur.every((c) => c < RIDE)).toBe(true);
  });
  it('the walk step needs 150 m gained along the line since the fix near the stop', () => {
    const from = (m) => play([[0, atM(140)], ...every(5, 40, () => atM(m))]).s.cur; // the first fix is 140 m from the stop: in the 150 m ring, outside the 40 m one
    expect(from(269)).toBe(0); // past stop 2 but 129 m gained
    expect(from(300)).toBe(RIDE); // 160 m gained
  });
  it('a loop line: standing 80 m from the boarding stop where its last stop is does not board', () => {
    const P = XY[0].map((v, d) => v + ((XY[1][d] - v) * 80) / CUM[1]);
    const loop = { ...ride, stopIds: [...ride.stopIds.slice(0, 3), 'back'], stopNames: ride.stopNames.slice(0, 4), to: { ...ride.to, id: 'back', coordinates: P } };
    const j = { ...bus, legs: [bus.legs[0], loop, bus.legs[2]] };
    expect(getDistance(P, XY[0])).toBeGreaterThan(60);
    expect(play(every(0, 60, () => P), { journey: j, state: board }).s.cur).toBe(1);
  });
  it('the fixes of a Ride still moving on do not board the next Ride, standing past its stop does not either', () => {
    const back = { ...bus, legs: [bus.legs[0], ride, { type: 'walk', from: ride.to, to: { ...ride.to, id: ride.stopIds[8], coordinates: XY[8] }, metres: 1200, minutes: 15, platformMin: 0 }, { ...ride, from: { ...ride.to, id: ride.stopIds[8], coordinates: XY[8] }, to: ride.to, stopIds: ride.stopIds.slice(8), stopNames: ride.stopNames.slice(8), departMin: AT + 45, arriveMin: AT + 50 }, bus.legs[2]] };
    const walking = { ...INITIAL_TRIP, cur: 3, since: AT + 20 };
    expect(play(every(20 * 60, 20 * 60 + 60, () => atM(CUM[9])), { journey: back, state: walking }).s.cur).toBe(3);
    const waiting = { ...INITIAL_TRIP, cur: 4, since: AT + 20, held: { legIndex: 3, departMin: AT + 45 } }; // Board of Ride 2
    expect(play(every(20 * 60, 20 * 60 + 60, () => atM(CUM[10])), { journey: back, state: waiting }).s.cur).toBe(4);
    expect(play(every(20 * 60, 20 * 60 + 60, () => atM(CUM[8])), { journey: back, state: waiting }).s.cur).toBe(4); // at its stop: still its Board
  });
  it('Metro: standing at its third station boards (good fixes only)', () => {
    const metro = SAMPLE_JOURNEY_PLAN.journeys[0];
    const m = legStopXY(metro.legs[1]);
    const held = { ...INITIAL_TRIP, cur: 1, held: { legIndex: 1, departMin: metro.legs[1].departMin } };
    const at = (accuracy) => play(every(0, 30, () => m[2]), { journey: metro, state: held, accuracy }).s.cur;
    expect(at(5)).toBe(2);
    expect(at(90)).toBe(1);
  });
  it('a 2-stop ride: at its get-off stop boards and alights, not before halfway; no crash', () => {
    const two = { ...ride, stopIds: ride.stopIds.slice(0, 2), stopNames: ride.stopNames.slice(0, 2), to: { ...ride.to, id: ride.stopIds[1], coordinates: XY[1] }, arriveMin: AT + 8.5 };
    const j = { ...bus, legs: [bus.legs[0], two, bus.legs[2]] };
    const r = play(every(0, 60, () => XY[1]), { journey: j, state: board });
    expect(r.cur.every((c) => c >= 1)).toBe(true);
    expect(r.cur).toEqual([...r.cur].sort((a, b) => a - b));
    expect(play(every(0, 60, () => atM(CUM[1] * 0.45)), { journey: j, state: board }).s.cur).toBe(1);
  });
  it('a second stop within 60 m of the boarding stop is not "further": the user at the stop does not board', () => {
    const P = north(XY[0], 50);
    const close = { ...ride, stopIds: [ride.stopIds[0], 'near'], stopNames: ride.stopNames.slice(0, 2), to: { ...ride.to, id: 'near', coordinates: P } };
    expect(play(every(0, 60, () => P), { journey: { ...bus, legs: [bus.legs[0], close, bus.legs[2]] }, state: board }).s.cur).toBe(1);
  });
  it('stops without coordinates: no crash, no boarding', () => {
    const blind = { ...ride, from: { ...ride.from, coordinates: null }, stopIds: ride.stopIds.map((id, i) => (i ? `no-${i}` : id)), to: { ...ride.to, coordinates: null } };
    const j = { ...bus, legs: [bus.legs[0], blind, bus.legs[2]] };
    expect(() => play(every(0, 60, () => XY[2]), { journey: j, state: board })).not.toThrow();
  });
  it('gives back the same state when nothing changed', () => {
    const s = play(every(0, 20, () => XY[0]), { state: board }).s;
    expect(advanceTrip(s, bus, fixAt(20, XY[0]))).toBe(s);
  });
});

describe('advanceTrip: a bus at its stop', () => {
  it('a bus 5 min late: the user with a good fix at the stop is still on Board, then the Ride when it leaves', () => {
    const r = play(every(0, 13 * 60, rides(12 * 60)));
    expect(r.cur[every(0, 8 * 60, rides(0)).length - 1]).toBe(1); // AT+8 min: its time (AT+7) passed
    expect(r.s.cur).toBe(RIDE);
  });
  it('a MetroBus Leg holds at its stop like an EMT one', () => {
    const mb = { ...bus, legs: bus.legs.map((l) => (l.type === 'ride' ? { ...l, mode: 'metrobus' } : l)) };
    const r = play(every(0, 8 * 60, rides(12 * 60)), { journey: mb });
    expect(r.s.cur).toBe(1); // AT+8: its time passed, the user still stands at the stop
  });
  it('no hold for a user nearer the get-off stop of a short ride', () => {
    const short = { ...bus, legs: [bus.legs[0], { ...ride, stopIds: ride.stopIds.slice(0, 2), stopNames: ride.stopNames.slice(0, 2), to: { ...ride.to, coordinates: north(XY[0], 180) }, arriveMin: AT + 8 }, bus.legs[2]] };
    const state = { ...INITIAL_TRIP, cur: 1, held: { legIndex: 1, departMin: AT + 7 } };
    expect(advanceTrip(state, short, fixAt(7.5 * 60, north(XY[0], 70))).cur).toBe(1);
    expect(advanceTrip(state, short, fixAt(7.5 * 60, north(XY[0], 120))).cur).toBe(RIDE);
  });
  it('the hold ends 10 min after the departure, so a frozen fix does not trap the trip', () => {
    const r = play(stand(0, 17 * 60 + 5, XY[0]));
    expect(r.cur[every(0, 16 * 60, () => 0).length - 1]).toBe(1); // AT+16: 9 min late
    expect(r.s.cur).toBe(RIDE); // AT+17.1: 10 min
  });
  it('Metro keeps the clock: a train that has left is a Ride whatever the poor platform fix says', () => {
    const metro = SAMPLE_JOURNEY_PLAN.journeys[0];
    const at = legStopXY(metro.legs[1])[0];
    expect(kinds(metro, advanceTrip(INITIAL_TRIP, metro, fixAt(11.2 * 60, at)))).toEqual(['walk:done', 'board:done', 'ride:current']); // the train left at AT+11
    expect(kinds(metro, advanceTrip(INITIAL_TRIP, metro, fixAt(10 * 60, at)))).toEqual(['walk:done', 'board:current', 'ride:next']);
  });
});

describe('advanceTrip: phones that sleep', () => {
  it('asleep from the stop to mid-ride, then fixes resume: on the Ride', () => {
    const waiting = play(stand(0, 100, XY[0]));
    expect(waiting.s.cur).toBe(1);
    const resumed = play(every(12 * 60, 12 * 60 + 60, (t) => atM(1200 + 8 * (t - 12 * 60))), { state: waiting.s });
    expect(resumed.s.cur).toBe(RIDE);
  });
  it('asleep from before the stop to mid-ride, the first fix is on the line: on the Ride once it moves', () => {
    const walking = play([[0, north(XY[0], 300)]]);
    const resumed = play(every(12 * 60, 12 * 60 + 60, (t) => atM(1200 + 8 * (t - 12 * 60))), { state: walking.s });
    expect(resumed.s.cur).toBe(RIDE);
  });
  it('asleep from the ride to after the arrival time: the final walk is current, not arrived', () => {
    const riding = play(every(0, 90, rides(40)));
    expect(riding.s.cur).toBe(RIDE);
    const [a, b] = [ride.to.coordinates, bus.legs[2].to.coordinates];
    const woke = play([[24 * 60, a.map((v, d) => v + (b[d] - v) * 0.7)]], { state: riding.s }); // on the final walk, 135 m from the Destination
    expect(kinds(bus, woke.s)).toEqual(['walk:done', 'board:done', 'ride:done', 'walk:current']);
  });
});

describe('advanceTrip: the Ride and the get-off stop', () => {
  const to = ride.to.coordinates;
  it('the effective departure follows the vehicle, in steps of more than half a minute: no float flicker', () => {
    let s = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 40 / 60, since: AT + 40 / 60 };
    const deps = [];
    every(40, 400, onTimetable(40)).forEach(([t, p]) => { s = advanceTrip(s, bus, fixAt(t, p)); if (s.dep !== deps.at(-1)) deps.push(s.dep); });
    expect(deps.length).toBeLessThan(3); // a vehicle on the timetable: the first estimate, hardly any change
    deps.slice(1).forEach((d, i) => expect(Math.abs(d - deps[i])).toBeGreaterThan(0.5));
  });
  it('a vehicle on the line 4 min behind: the arrival moves with it', () => {
    const start = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7 }; // on the Ride by the clock, the planned AT+7
    const late = play(every(11 * 60, 15 * 60, onTimetable(11 * 60)), { state: start });
    expect(late.s.cur).toBe(RIDE);
    expect(Math.abs(late.s.dep - (AT + 11))).toBeLessThan(0.1); // it left at AT+11
  });
  it('at the get-off stop and then away from it: alighted, 4 min before the arrival time', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7 };
    const at = (t, p) => advanceTrip(state, bus, fixAt(t, p));
    const seen = at(19 * 60, north(to, 20)); // AT+19
    expect(seen.cur).toBe(RIDE);
    expect(seen.seen).not.toBeNull();
    expect(advanceTrip(seen, bus, fixAt(19 * 60 + 10, north(to, 100))).cur).toBe(WALK2);
  });
  it('staying at the stop 45 s is alighting', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7 };
    const a = advanceTrip(state, bus, fixAt(19 * 60, north(to, 20)));
    expect(advanceTrip(a, bus, fixAt(19 * 60 + 40, north(to, 25))).cur).toBe(RIDE);
    expect(advanceTrip(a, bus, fixAt(19 * 60 + 46, north(to, 25))).cur).toBe(WALK2);
  });
  it('a fix just past the end of the line (a phone that woke after the stop) is alighting', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7, far: 11.5 };
    const beyond = [to[0] - 0.0012, to[1] - 0.00045]; // about 130 m beyond the last stop, on along the line
    expect(advanceTrip(state, bus, fixAt(22 * 60, beyond)).cur).toBe(WALK2);
  });
  it('a bus passing within 60 m of the get-off stop early does not alight (a loop line)', () => {
    const loop = { ...bus, legs: [bus.legs[0], { ...ride, stopIds: [...ride.stopIds.slice(0, -1), ride.stopIds[0]], to: ride.from }, bus.legs[2]] };
    const r = play(every(0, 90, rides(40)), { journey: loop });
    expect(getDistance(r.s.fixes.at(-1).p, ride.from.coordinates)).toBeLessThan(500); // it did pass within reach of the "last" stop
    expect(r.s.cur).toBe(RIDE);
    const start = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7 };
    const at = advanceTrip(start, loop, fixAt(8 * 60, ride.from.coordinates)); // a good fix AT the stop, 1 min into the ride
    expect(at.cur).toBe(RIDE);
    expect(advanceTrip(at, loop, fixAt(8 * 60 + 5, north(ride.from.coordinates, 120))).cur).toBe(RIDE); // and away from it: not "left the stop" 
  });
  it('a route that passes its get-off stop in its second half, before it loops back, does not alight there', () => {
    const k = 6;
    const stops = [...ride.stopIds.slice(0, 10), ride.stopIds[k]]; // 0 to 9, then back to stop 6
    const xy = [...XY.slice(0, 10), XY[k]];
    const loop = { ...bus, legs: [bus.legs[0], { ...ride, stopIds: stops, stopNames: stops, to: { ...ride.to, coordinates: XY[k] }, arriveMin: AT + 7 + 10 * (4 / 3) }, bus.legs[2]] };
    const at = (t) => { const i = Math.min(10, (t - 7 * 60) / 80); const n = Math.min(9, Math.floor(i)); return i < 0 ? XY[0] : xy[n].map((v, d) => v + (xy[n + 1][d] - v) * (i - n)); };
    const r = play(every(0, 22 * 60, at), { journey: loop });
    const leaves = r.cur.findIndex((c) => c > RIDE) * 5;
    expect(leaves).toBeGreaterThan(20 * 60 - 60); // the ride ends at 7 min + 10 x 80 s = AT+20:20
  });
  it('coming to the stop is not leaving it', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7, far: 11.5, seen: T0 + 21 * 60000, fixes: [{ p: atM(TOTAL - 150), at: T0 + 21 * 60000 }] };
    expect(advanceTrip(state, bus, fixAt(21 * 60 + 10, atM(TOTAL - 80))).cur).toBe(RIDE);
  });
  it('a red light 50 m short of the stop for 90 s does not end the Ride, and the arrival moves with it', () => {
    const short = 22 * 60 + 40; // the timetable has it there about 20 s before AT+23
    const halt = (t) => (t < short ? atM((TOTAL - 50) * Math.max(0, (t - 7 * 60) / (short - 7 * 60))) : atM(TOTAL - 50));
    const r = play(every(0, short + 90, halt));
    expect(r.s.cur).toBe(RIDE);
    const off = play(every(short + 95, short + 180, (t) => (t < short + 110 ? atM(TOTAL - 50 + 5 * (t - short - 95)) : north(ride.to.coordinates, 1.4 * (t - short - 110)))), { state: r.s });
    expect(off.s.cur).toBe(WALK2);
  });
  it('a good fix on the line before the stop moves the arrival with the vehicle, but the Ride ends 15 min past boarding plus the ride time', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 7, since: AT + 7 };
    const mid = atM(CUM[6]);
    expect(advanceTrip(state, bus, fixAt(24 * 60, mid)).cur).toBe(RIDE); // 1 min late
    expect(advanceTrip(state, bus, fixAt(39 * 60, mid)).cur).toBeGreaterThan(RIDE); // 16 min late
    expect(advanceTrip(state, bus, { ...when(24 * 60), fix: null }).cur).toBeGreaterThan(RIDE); // no fix: the clock
  });
});

describe('advanceTrip: the final walk', () => {
  const after = { ...INITIAL_TRIP, cur: WALK2, dep: null };
  const dest = bus.legs[2].to.coordinates;
  it('is done within 40 m of the Destination, not 300 m away', () => {
    expect(tripView(advanceTrip(after, bus, fixAt(26 * 60, north(dest, 30))), bus).arrived).toBe(true);
    expect(tripView(advanceTrip(after, bus, fixAt(26 * 60, north(dest, 300))), bus).arrived).toBe(false);
  });
  it('with a good fix away from it the arrival time does not end it; with no good fix it does', () => {
    expect(advanceTrip(after, bus, fixAt(32 * 60, north(dest, 300))).cur).toBe(WALK2);
    expect(advanceTrip(after, bus, { ...when(30 * 60), fix: null }).cur).toBe(4);
  });
});

describe('advanceTrip: a Transfer', () => {
  // The same bus again the other way: ride 2 starts where ride 1 ends, at the same stop (no walk between).
  const back = { ...ride, from: ride.to, to: ride.from, stopIds: [...ride.stopIds].reverse(), stopNames: [...ride.stopNames].reverse(), departMin: AT + 25, arriveMin: AT + 41 };
  const transfer = { ...bus, legs: [bus.legs[0], ride, back, bus.legs[2]] }; // walk 0, board 1, ride 2, board 3, ride 4, walk 5
  const to = ride.to.coordinates;
  it('after ride 1: Board 2 at the same stop, held while the bus is late, the Ride when it leaves along the line', () => {
    const alighted = play(stand(19 * 60, 19 * 60 + 50, north(to, 10)), { state: { ...INITIAL_TRIP, cur: 2, dep: AT + 7, since: AT + 7, far: 11 }, journey: transfer });
    expect(alighted.s.cur).toBe(3); // Board of ride 2
    const waiting = play(stand(19 * 60 + 55, 26 * 60, north(to, 10)), { state: alighted.s, journey: transfer });
    expect(waiting.s.cur).toBe(3); // the bus of AT+25 has not come: a good fix at the stop holds
    const back2 = (t) => atM(TOTAL - 4 * (t - 26 * 60));
    const left = play(every(26 * 60 + 5, 27 * 60 + 30, back2), { state: waiting.s, journey: transfer });
    expect(left.s.cur).toBe(4); // Ride 2
    expect(Math.abs(left.s.dep - (AT + 26))).toBeLessThan(1);
  });
});

describe('advanceTrip: Ride 2 starts back along the same street', () => {
  // Ride 1 goes to stop 12; Ride 2 runs from stop 8 to 12 again (a walk back between them).
  const place = (k) => ({ ...ride.to, id: ride.stopIds[k], coordinates: XY[k] });
  const part = (a, b, departMin) => ({ ...ride, from: place(a), to: place(b), stopIds: ride.stopIds.slice(a, b + 1), stopNames: ride.stopNames.slice(a, b + 1), departMin, arriveMin: departMin + (b - a) * (4 / 3) });
  const change = { type: 'walk', from: ride.to, to: place(8), metres: 1200, minutes: 15, platformMin: 0 };
  const back = { ...bus, legs: [bus.legs[0], ride, change, part(8, 12, AT + 45), bus.legs[2]] }; // walk 0, board 1, ride 2, walk 3, board 4, ride 5, walk 6
  it('the fixes of Ride 1 do not board Ride 2', () => {
    const r = play(every(0, 30 * 60, (t) => (t < 23 * 60 ? onTimetable(7 * 60)(t) : north(XY[12], Math.min(80, t - 23 * 60)))), { journey: back });
    expect(r.s.cur).toBe(3);
  });
  it('a vehicle that goes on after the clock said "get off" does not board Ride 2: the run starts past its stop', () => {
    const walking = { ...INITIAL_TRIP, cur: 3, since: AT + 20 };
    expect(play(every(20 * 60, 23 * 60, (t) => atM(CUM[8] + 300 + 5 * (t - 20 * 60))), { journey: back, state: walking }).s.cur).toBe(3);
  });
  it('a run that starts at its stop does', () => {
    const walking = { ...INITIAL_TRIP, cur: 3, since: AT + 20 };
    expect(play(every(30 * 60, 32 * 60, (t) => atM(CUM[8] + 5 * (t - 30 * 60))), { journey: back, state: walking }).s.cur).toBe(5);
  });
  it('a phone that slept through the transfer (the walk is 10 min old) boards where it wakes', () => {
    const walking = { ...INITIAL_TRIP, cur: 3, since: AT + 20 };
    expect(play(every(46 * 60, 48 * 60, (t) => atM(CUM[8] + 300 + 5 * (t - 46 * 60))), { journey: back, state: walking }).s.cur).toBe(5);
  });
});

describe('advanceTrip with liveJourney, as the app runs them', () => {
  /** Plays [seconds, position or null] through both (null: no new fix); the state, Journey and current step after each. */
  const trip = (journey, samples, state = INITIAL_TRIP) => {
    let s = state;
    let fix = null;
    return samples.map(([t, p]) => {
      if (p) fix = fixAt(t, p).fix;
      let live;
      for (let n = 0; n < 5; n += 1) {
        live = liveJourney(journey, { nowMin: AT + t / 60, origin: fix && { coordinates: fix.position }, locked: s.held ?? undefined, trip: tripOf(s, journey), originAgeMin: fix ? Math.min(3, (T0 + t * 1000 - fix.fixAtMs) / 60000) : 0 });
        const next = advanceTrip(s, live, { ...when(t), fix });
        if (next === s) break;
        s = next;
      }
      return { s, live, cur: s.cur };
    });
  };
  const row = (atMin) => ({ atMin, live: false, line: '32', headsign: ride.headsign });
  const stop2 = { ...ride.to, id: 'x', coordinates: north(ride.to.coordinates, 200) };
  const second = { ...ride, from: stop2, to: ride.from, stopIds: ['x', ...[...ride.stopIds].reverse().slice(1)], departMin: AT + 28, arriveMin: AT + 44, departures: [row(AT + 28), row(AT + 38), row(AT + 48)] };
  const change = { type: 'walk', from: ride.to, to: stop2, metres: 260, minutes: 4, platformMin: 0 };
  const transfer = { ...bus, legs: [bus.legs[0], ride, change, second, bus.legs[2]] }; // walk 0, board 1, ride 2, walk 3, board 4, ride 5, walk 6

  it('a transfer walk with no good fix keeps its departure and boards by the clock', () => {
    const r = trip(transfer, [...every(0, 8 * 60, rides(7 * 60)), ...every(8 * 60 + 5, 29 * 60, () => null)]);
    const at = (min) => r[(min * 60) / 5];
    expect(at(25).cur).toBe(3);
    expect(at(25).live.legs[3].departMin).toBe(AT + 28);
    expect(at(28.5).cur).toBe(5);
  });

  const order = (r) => r.map((x) => x.cur).filter((c, i, a) => c !== a[i - 1]);
  const drive = (t) => (t < 23 * 60 ? onTimetable(7 * 60)(t) : t < 30 * 60 ? ride.to.coordinates.map((v, d) => v + (bus.legs[2].to.coordinates[d] - v) * ((t - 23 * 60) / 420)) : bus.legs[2].to.coordinates);
  it('over midnight: the service-day minutes go on past 1440', () => {
    const by = 1430 - AT; // planned at 23:50
    const late = { ...bus, legs: bus.legs.map((l) => (l.type === 'walk' ? l : { ...l, departMin: l.departMin + by, arriveMin: l.arriveMin + by, departures: l.departures.map((d) => ({ ...d, atMin: d.atMin + by })) })) };
    expect(order(trip(late, every(by * 60, (by + 31) * 60, (t) => drive(t - by * 60))))).toEqual([1, 2, 3, 4]);
  });
  it('GO pressed when already riding: the Ride once the fixes show it, then the walk and the arrival', () => {
    const r = trip(bus, every(19 * 60, 31 * 60, drive));
    expect(order(r)).toEqual([0, 2, 3, 4]);
    expect(r[15].cur).toBe(2); // within 75 s: this bus does 4 m/s
    expect(r[15].live.arriveMin).toBeGreaterThan(AT + 29);
    expect(r[15].live.arriveMin).toBeLessThan(AT + 31);
  });
  it('no first walk and no last walk: Board, Ride, arrived', () => {
    const bare = { ...bus, legs: [ride] };
    expect(order(trip(bare, every(0, 24 * 60, drive)))).toEqual([0, 1, 2]);
    expect(order(trip(bare, every(0, 24 * 60, () => null)))).toEqual([0, 1, 2]); // no fix at all
  });
  it('a ride whose stops between have no coordinates', () => {
    const r = { ...ride, stopIds: ride.stopIds.map((id, i) => (i % 12 ? `no-${i}` : id)) };
    expect(order(trip({ ...bus, legs: [bus.legs[0], r, bus.legs[2]] }, every(0, 31 * 60, (t) => (t < 7 * 60 ? XY[0] : t < 23 * 60 ? XY[0].map((v, d) => v + (XY[12][d] - v) * ((t - 420) / 960)) : drive(t)))))).toEqual([1, 2, 3, 4]);
  });
  // The planner offers no such Journey; a walk to a stop of unknown place ends only by motion, so with no fix it stays the step.
  it.each([['boarding', 0, 0], ['get-off', 12, 4], ['both', null, 0]])('%s stop without coordinates: no crash, arrives with fixes', (_, k, noFix) => {
    const nowhere = (p, i) => (k === null || k === i ? { ...p, id: 'none', coordinates: null } : p);
    const [from, to] = [nowhere(ride.from, 0), nowhere(ride.to, 12)];
    const r = { ...ride, from, to, stopIds: [from.id, ...ride.stopIds.slice(1, -1), to.id] };
    const j = { ...bus, legs: [{ ...bus.legs[0], to: from }, r, { ...bus.legs[2], from: to }] };
    expect(trip(j, every(0, 31 * 60, drive)).at(-1).cur).toBe(4);
    expect(order(trip(j, [...every(0, 60, drive), ...every(65, 31 * 60, () => null)])).at(-1)).toBe(noFix);
  });
});

describe('advanceTrip: noise', () => {
  it('the step never goes back whatever the fixes do', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const samples = every(0, 40 * 60, (t) => (t < 100 ? north(XY[0], 300 * rnd()) : rnd() < 0.3 ? north(atM(TOTAL * rnd()), 400 * rnd()) : atM(8 * (t - 100) + 60 * rnd())));
    const r = play(samples);
    expect(r.cur).toEqual([...r.cur].sort((a, b) => a - b));
  });
});

describe('tripOf and stepsOf', () => {
  it('tell the trip state to liveJourney: the current step, the departure and the notes', () => {
    const state = { ...INITIAL_TRIP, cur: RIDE, dep: AT + 6, since: AT + 5, missed: { 1: AT + 1 } };
    expect(stepsOf(bus).map((x) => x.kind)).toEqual(['walk', 'board', 'ride', 'walk']);
    expect(tripOf(state, bus)).toEqual({ legIndex: 1, kind: 'ride', departMin: AT + 6, since: AT + 5, missed: { 1: AT + 1 }, fix: undefined });
    expect(tripOf({ ...state, cur: 4 }, bus).legIndex).toBe(3); // arrived: past every Leg
  });
});

describe('currentStopIndex', () => {
  const leg = { stopIds: ['a', 'b', 'c', 'd'], departMin: 100, arriveMin: 109, stopOffsets: [0, 2, 5, 9] };
  it('follows the timetable offsets and the clock', () => {
    expect([99, 100, 101.9, 102, 104, 105, 108, 109, 120].map((n) => currentStopIndex(leg, n))).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
  });
  it('spreads the stops evenly when the Leg has no offsets', () => {
    const { stopOffsets, ...plain } = leg; // eslint-disable-line no-unused-vars
    expect(currentStopIndex(plain, 103)).toBe(1);
    expect(currentStopIndex(plain, 106)).toBe(2);
  });
});
