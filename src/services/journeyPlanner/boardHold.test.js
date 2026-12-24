// The Board card and the bus marker follow ONE departure (#192, audit F1, F2, F1b), through the real liveJourney, tripProgress
// and busMarkerTarget, fed answer by answer as useLiveJourney feeds them.
import { describe, it, expect } from 'vitest';
import { INITIAL_TRIP } from './tripProgress';
import { followRow, liveJourney, liveJourneys, arrivalsKey } from './liveJourney';
import { activePreviewHold } from '../../components/journey/useLiveJourney';
import { busMarkerTarget } from './busMarkerTarget';
import { makeTripWorld } from './liveTripHarness';

export const AT = 600; // service-day minute of t = 0
export const T0 = 1e9; // wall ms of t = 0
const STOP = [-0.37, 39.47];
const FAR = [-0.37, 39.479]; // 1 km north: the get-off stop
const away = (m) => [STOP[0], STOP[1] + m / 111195];
const toWall = (m) => T0 + (m - AT) * 60000;

export const legOf = (mode = 'bus', timetable = [AT + 7, AT + 20]) => ({
  type: 'ride', mode, lines: ['16'], headsign: 'Vinalesa', from: { id: 'h0', name: 'h0', coordinates: STOP }, to: { id: 'h9', name: 'h9', coordinates: FAR },
  stopIds: ['h0', 'h9'], stopNames: ['h0', 'h9'], stopOffsets: [0, 30], departMin: timetable[0], departLine: '16', departHeadsign: 'Vinalesa', arriveMin: timetable[0] + 30,
  departures: timetable.map((atMin) => ({ atMin, live: false, line: '16', headsign: 'Vinalesa' })),
});
const walkLeg = { type: 'walk', from: { coordinates: STOP }, to: { coordinates: STOP }, metres: 0, plannedMetres: 0, minutes: 0, platformMin: 0 };
export const journeyOf = (leg) => ({ id: 'J', legs: [walkLeg, leg], leaveMin: AT, arriveMin: leg.arriveMin, totalMin: 20, transfers: 0, walkMetres: 0 });

/** A live row read at `seenSec` seconds. */
export const row = (atMin, seenSec, over = {}) => ({ atMin, line: '16', headsign: 'Vinalesa', seenMs: T0 + seenSec * 1000, targetMs: toWall(atMin), ...over });

/** `world.tick(t, {rows, fix})`: t in seconds; `rows` is the stop's answer (omit: the cached one stays), `fix` { p, accuracy, at } (omit: no new fix). */
export const makeWorld = (journey, { state, chosen } = {}) => {
  const w = makeTripWorld(journey, { toMin: (ms) => AT + (ms - T0) / 60000, toWall, state: state ?? { ...INITIAL_TRIP, cur: 1 }, chosen });
  const tick = w.tick;
  w.tick = (t, o = {}) => tick(T0 + t * 1000, o);
  return w;
};

const atStop = (t) => ({ p: STOP, at: T0 + t * 1000 });

describe('the Board hold moves with its row (F2)', () => {
  it('a bus that loses 0.4 min per answer for 8 answers (3.2 min) is still the held bus: card and marker follow it', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    for (let k = 1; k <= 8; k += 1) {
      w.tick(20 * k, { rows: [row(AT + 7 + 0.4 * k, 20 * k), row(AT + 20, 20 * k)], fix: atStop(20 * k) });
      expect(w.card).toMatchObject({ live: true, atMin: AT + 7 + 0.4 * k });
      expect(w.marker.atMin).toBe(w.card.atMin);
    }
    expect(w.s.held.departMin).toBeCloseTo(AT + 10.2, 5);
    expect(w.s.cur).toBe(1); // still waiting at the stop
  });

  it('with no good fix at all the clock boards at the moved minute, not the first one', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)] });
    w.tick(300, { rows: [row(AT + 8.5, 300), row(AT + 20, 300)] });
    w.tick(7.2 * 60, { rows: [row(AT + 8.5, 432), row(AT + 20, 432)] }); // past the first minute (AT+7)
    expect(w.s.cur).toBe(1);
    w.tick(8.6 * 60, { rows: [row(AT + 8.5, 516), row(AT + 20, 516)] });
    expect(w.s.cur).toBe(2);
  });

  it('never slides to a neighbour: the bus vanished early and only its 2-min neighbour is left; the card counts down on the old minute', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 7, AT + 9, AT + 20])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 9, 0), row(AT + 20, 0)], fix: atStop(0) });
    expect(w.card.atMin).toBe(AT + 7);
    w.tick(20, { rows: [row(AT + 9, 20), row(AT + 20, 20)], fix: atStop(20) });
    expect(w.departMin).toBe(AT + 7); // not AT+9
    expect(w.card).toBeUndefined(); // no row: counted down, no live sign
    expect(w.marker.atMin).toBe(AT + 7); // the marker counts the same minute
    expect(w.s.held.departMin).toBe(AT + 7);
  });

  it('two rows fit: the nearer one by the shared step, and the hold keeps the identity it had', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 7, AT + 9, AT + 20])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    w.tick(20, { rows: [row(AT + 8, 20), row(AT + 9, 20), row(AT + 20, 20)], fix: atStop(20) }); // 8 is the delayed 7, 9 is a new bus
    expect(w.card.atMin).toBe(AT + 8);
    expect(w.s.held.siblings).toEqual([AT + 9, AT + 20]);
    w.tick(40, { rows: [row(AT + 9, 40), row(AT + 20, 40)], fix: atStop(40) }); // the 8 vanished: the 9 is its neighbour
    expect(w.departMin).toBe(AT + 8);
    expect(w.card).toBeUndefined();
  });

  it('a row that vanishes early (not due) keeps counting down; the hold and the marker stay on it', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    w.tick(60, { rows: [row(AT + 20, 60)], fix: atStop(60) }); // the 7 is gone from a newer answer, 6 min early
    expect(w.departMin).toBe(AT + 7);
    expect(w.marker.atMin).toBe(AT + 7);
    expect(w.marker.gone).toBeUndefined();
  });
});

describe('the held bus is gone and past due: the next departure, never a frozen "Arriving" (F2)', () => {
  const setup = () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    return w;
  };
  it('20 s past due with a newer answer that lacks the bus: the card and the marker move to the next one', () => {
    const w = setup();
    w.tick(7 * 60 + 10, { rows: [row(AT + 20, 430)], fix: atStop(430) }); // 10 s past: not yet
    expect(w.departMin).toBe(AT + 7);
    w.tick(7 * 60 + 25, { rows: [row(AT + 20, 445)], fix: atStop(445) });
    expect(w.departMin).toBe(AT + 20);
    expect(w.card).toMatchObject({ live: true, atMin: AT + 20 });
    expect(w.marker).toMatchObject({ atMin: AT + 20 });
    expect(w.marker.gone).toBeUndefined();
    expect(w.s.held.departMin).toBe(AT + 20); // the hold is the next bus now
    expect(w.s.cur).toBe(1);
  });
  it('a failed fetch (the cached rows stay, nothing newer) is not a departed bus', () => {
    const w = setup();
    w.tick(7 * 60 + 40, { fix: atStop(460) }); // the cache still holds the old rows
    expect(w.departMin).toBe(AT + 7);
    expect(w.card).toMatchObject({ live: true, atMin: AT + 7 });
  });
  it('a failed fetch drops the rows past due from the cache, but the rows left are no newer answer: the bus is not gone', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 45])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    w.tick(7 * 60 + 40, { rows: [row(AT + 20, 0)], fix: atStop(460) }); // the fallback: the 7 is past its dwell, the 20 keeps its old response time
    expect(w.departMin).toBe(AT + 7);
    expect(w.marker.atMin).toBe(AT + 7);
  });
  it('an empty answer is not a departed bus either: the card stays on its minute (the timetable has no row near it)', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 45])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 20, 0)], fix: atStop(0) });
    w.tick(7 * 60 + 40, { rows: [], fix: atStop(460) });
    expect(w.departMin).toBe(AT + 7);
    expect(w.s.held.departMin).toBe(AT + 7);
    expect(w.marker.atMin).toBe(AT + 7);
  });
  it('a hold on a timetable minute the user chose stays while it is not due, and with an empty answer', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 7, AT + 30])), { chosen: { departMin: AT + 7, line: '16', headsign: 'Vinalesa' } });
    w.tick(0, { fix: atStop(0) });
    expect(w.s.held.seenMs).toBeUndefined();
    w.tick(60, { rows: [row(AT + 20, 60)], fix: atStop(60) }); // a later live bus, but the 7 is not due yet and was chosen
    expect(w.departMin).toBe(AT + 7);
    w.tick(7 * 60 + 40, { rows: [], fix: atStop(460) }); // an empty answer: no evidence
    expect(w.departMin).toBe(AT + 7);
  });
  it('a hold on a timetable minute that is past due moves to the later live bus: never a frozen "Arriving"', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 7, AT + 30])), { chosen: { departMin: AT + 7, line: '16', headsign: 'Vinalesa' } });
    w.tick(0, { fix: atStop(0) });
    w.tick(7 * 60 + 40, { rows: [row(AT + 20, 460)], fix: atStop(460) });
    expect(w.departMin).toBe(AT + 20);
    expect(w.card).toMatchObject({ live: true, atMin: AT + 20 });
    expect(w.marker.atMin).toBe(AT + 20);
    expect(w.s.held.departMin).toBe(AT + 20);
  });
  it('Metro rows (no response time) are unchanged: the hold stays on its minute', () => {
    const w = makeWorld(journeyOf(legOf('metro')));
    w.tick(0, { rows: [{ atMin: AT + 7, line: '16', headsign: 'Vinalesa' }, { atMin: AT + 20, line: '16', headsign: 'Vinalesa' }] });
    w.tick(7 * 60 + 40, { rows: [{ atMin: AT + 20, line: '16', headsign: 'Vinalesa' }] });
    expect(w.departMin).toBe(AT + 7);
  });
});

describe('the marker follows the Journey\'s departure, earlier or later (F1)', () => {
  const dep = (atMin, extra = {}) => ({ atMin, line: '16', headsign: 'Vinalesa', live: false, ...extra });
  const liveDep = (atMin, seenSec) => dep(atMin, { live: true, seenMs: T0 + seenSec * 1000, targetMs: toWall(atMin) });
  const ask = (deps, chosen, prev, { choiceKey = null } = {}) => {
    const leg = { ...legOf(), departures: deps, departMin: chosen.atMin };
    const j = { id: 'J', legs: [walkLeg, leg] };
    return busMarkerTarget({ live: j, planned: journeyOf(legOf()), view: 'trip', step: { legIndex: 1, kind: 'board' }, nowMs: T0 + 21 * 1000, toWall, choiceKey, prev });
  };

  it('the card takes an EARLIER live bus that became catchable: the marker moves to it', () => {
    const first = ask([dep(AT + 7), dep(AT + 20)], dep(AT + 7), null);
    expect(first.atMin).toBe(AT + 7);
    const live = [liveDep(AT + 0.35, 20), dep(AT + 7), dep(AT + 20)];
    const moved = ask(live, live[0], first);
    expect(moved.atMin).toBe(AT + 0.35);
    expect(moved.id).not.toBe(first.id);
    expect(moved.row).not.toBeNull();
  });
  it('an earlier bus 2 min before the followed one is another bus when both are in one answer', () => {
    const first = ask([liveDep(AT + 9, 0), liveDep(AT + 7, 0)].sort((a, b) => a.atMin - b.atMin), liveDep(AT + 9, 0), null);
    expect(first.atMin).toBe(AT + 9);
    const rows = [liveDep(AT + 7, 20), liveDep(AT + 9, 20)];
    expect(ask(rows, rows[0], first).atMin).toBe(AT + 7);
  });
  it('a drift of the same bus under 3 min is not another bus, earlier or later', () => {
    const first = ask([liveDep(AT + 7, 0)], liveDep(AT + 7, 0), null);
    for (const drift of [-2.5, -1, 1, 2.5]) {
      const rows = [liveDep(AT + 7 + drift, 20)];
      const next = ask(rows, rows[0], first);
      expect(next.id).toBe(first.id);
      expect(next.atMin).toBe(AT + 7 + drift);
    }
  });
  it('the user\'s explicit choice stays respected: a new choice key is a new departure', () => {
    const rows = [liveDep(AT + 7, 0), liveDep(AT + 12, 0)];
    const a = ask(rows, rows[0], null, { choiceKey: null });
    const b = ask(rows, rows[1], a, { choiceKey: 'J|12|16|Vinalesa' });
    expect(b.atMin).toBe(AT + 12);
    expect(b.id).not.toBe(a.id);
    expect(ask(rows, rows[1], b, { choiceKey: 'J|12|16|Vinalesa' }).id).toBe(b.id);
  });
});

describe('the clock does not board a bus while the last good place is at the stop (F1b)', () => {
  const NEAR = away(20);
  const onBoard = (leg = legOf()) => {
    const w = makeWorld(journeyOf(leg));
    w.tick(0, { fix: { p: NEAR, at: T0 } }); // one good fix at the stop
    return w;
  };
  it('the fixes went stale: past the departure it still waits, up to 10 min after that fix (R1)', () => {
    const w = onBoard();
    w.tick(8 * 60); // no new fix: the last one is 8 min old
    expect(w.s.cur).toBe(1);
    w.tick(9.9 * 60);
    expect(w.s.cur).toBe(1);
    w.tick(10 * 60 + 5);
    expect(w.s.cur).toBe(2); // 10 min after the fix: the clock decides
  });
  it('poor fixes (90 m accuracy) do the same', () => {
    const w = onBoard();
    w.tick(8 * 60, { fix: { p: NEAR, accuracy: 90, at: T0 + 8 * 60000 } });
    expect(w.s.cur).toBe(1);
  });
  it('a user with no good fix ever keeps the clock', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0);
    w.tick(7 * 60 + 1);
    expect(w.s.cur).toBe(2);
    const poor = makeWorld(journeyOf(legOf()));
    poor.tick(0, { fix: { p: NEAR, accuracy: 200, at: T0 } });
    poor.tick(7 * 60 + 1, { fix: { p: NEAR, accuracy: 200, at: T0 + 421000 } });
    expect(poor.s.cur).toBe(2);
  });
  it('the last good place away from the stop does not hold: the clock boards', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { fix: { p: away(400), at: T0 } });
    w.tick(7 * 60 + 1);
    expect(w.s.cur).toBe(2);
  });
  it('the last good place nearer the get-off stop does not hold', () => {
    const short = { ...legOf(), to: { id: 'h1', coordinates: away(160) }, stopIds: ['h0', 'h1'] };
    const w = makeWorld(journeyOf(short));
    w.tick(0, { fix: { p: away(120), at: T0 } });
    w.tick(7 * 60 + 1);
    expect(w.s.cur).toBe(2);
  });
  it('Metro keeps the clock', () => {
    const w = onBoard(legOf('metro'));
    w.tick(7 * 60 + 1);
    expect(w.s.cur).toBe(2);
  });
  it('waking mid-ride with a poor fix: on the Ride 10 min after the last good fix; with a good fix on the line at once', () => {
    const w = onBoard();
    w.tick(9 * 60, { fix: { p: away(600), accuracy: 200, at: T0 + 9 * 60000 } });
    expect(w.s.cur).toBe(1);
    w.tick(10 * 60 + 10, { fix: { p: away(900), accuracy: 200, at: T0 + 610000 } });
    expect(w.s.cur).toBe(2);
    const g = onBoard();
    g.tick(12 * 60, { fix: { p: away(600), at: T0 + 12 * 60000 } });
    expect(g.s.cur).toBe(2);
  });
});

describe('R1: the last good place holds at most 10 min after that fix, whatever the hand-overs', () => {
  // buses every 5 min from AT+7 in every answer; the rider's GPS died on the bus: one good fix at the stop at t = 0
  const feed = (t) => [0, 1, 2, 3, 4].map((k) => AT + 7 + 5 * k).filter((m) => toWall(m) > T0 + t * 1000 - 15000).map((m) => row(m, t));
  it('boards by the clock 10 min after the good fix, on an effective departure that is not in the future', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 60])));
    w.tick(0, { rows: feed(0), fix: atStop(0) });
    for (let t = 20; t <= 590; t += 20) w.tick(t, { rows: feed(t) });
    expect(w.s.cur).toBe(1); // 9.8 min: still waiting, the card is on a later bus (hand-overs)
    expect(w.departMin).toBeGreaterThan(AT + 9.8);
    w.tick(610, { rows: feed(610) });
    expect(w.s.cur).toBe(2);
    expect(w.s.dep).toBeLessThanOrEqual(AT + 610 / 60 + 1e-9);
    expect(w.s.dep).toBeGreaterThan(AT + 610 / 60 - 1e-9); // the effective departure is now: a bus still 10 min away is not the one boarded
  });
  it('with a fresh good fix at the stop the rider keeps waiting, hand-over after hand-over', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 60])));
    for (let t = 0; t <= 800; t += 20) w.tick(t, { rows: feed(t), fix: atStop(t) });
    expect(w.s.cur).toBe(1);
  });
});

describe('R2: a fresh real reading (up to 150 m accuracy) inside the stop ring is evidence of waiting', () => {
  const poor = (t, p = STOP_NEAR) => ({ p, accuracy: 80, at: T0 + t * 1000 });
  const STOP_NEAR = away(20);
  it('readings of 80 m at the stop: still on Board past the departure, up to 10 min', () => {
    const w = makeWorld(journeyOf(legOf()));
    for (let t = 0; t <= 8 * 60; t += 5) w.tick(t, { fix: poor(t) });
    expect(w.s.cur).toBe(1);
    for (let t = 8 * 60 + 5; t <= 17 * 60 + 10; t += 5) w.tick(t, { fix: poor(t) });
    expect(w.s.cur).toBe(2); // the 10 min limit
  });
  it('the readings go outside the ring: the clock boards', () => {
    const w = makeWorld(journeyOf(legOf()));
    for (let t = 0; t <= 7 * 60; t += 5) w.tick(t, { fix: poor(t) });
    w.tick(7 * 60 + 5, { fix: poor(7 * 60 + 5, away(400)) });
    expect(w.s.cur).toBe(2);
  });
  it('unreliable readings (200 m) are no evidence; Metro never waits', () => {
    const w = makeWorld(journeyOf(legOf()));
    w.tick(0, { fix: { p: STOP_NEAR, accuracy: 200, at: T0 } });
    w.tick(7 * 60 + 5, { fix: { p: STOP_NEAR, accuracy: 200, at: T0 + 425000 } });
    expect(w.s.cur).toBe(2);
    const m = makeWorld(journeyOf(legOf('metro')));
    for (let t = 0; t <= 7 * 60 + 5; t += 5) m.tick(t, { fix: poor(t) });
    expect(m.s.cur).toBe(2);
  });
  it('a reading nearer the get-off stop is not waiting', () => {
    const short = { ...legOf(), to: { id: 'h1', coordinates: away(160) }, stopIds: ['h0', 'h1'] };
    const w = makeWorld(journeyOf(short));
    for (let t = 0; t <= 7 * 60 + 5; t += 5) w.tick(t, { fix: poor(t, away(120)) });
    expect(w.s.cur).toBe(2);
  });
});

describe('R3: a hold made on a timetable minute before the first live answer is provisional', () => {
  const setup = (chosen) => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 7, AT + 30])), { chosen });
    w.tick(0, { fix: atStop(0) }); // Board held on the timetable minute AT+7
    return w;
  };
  it('the first live answer of its Line and terminus with no row near it: the card takes the catchable live bus at once', () => {
    const w = setup();
    expect(w.s.held.seenMs).toBeUndefined();
    w.tick(10, { rows: [row(AT + 14, 10), row(AT + 25, 10)], fix: atStop(10) });
    expect(w.card).toMatchObject({ live: true, atMin: AT + 14 });
    expect(w.s.held).toMatchObject({ departMin: AT + 14 });
    expect(w.marker.atMin).toBe(AT + 14);
  });
  it('then the normal identity rules: no oscillation over later answers', () => {
    const w = setup();
    const seen = [];
    for (let k = 0; k < 20; k += 1) { w.tick(10 + 20 * k, { rows: [row(AT + 14 + 0.1 * k, 10 + 20 * k), row(AT + 25, 10 + 20 * k)], fix: atStop(10 + 20 * k) }); seen.push(w.departMin); }
    expect(seen.every((m, i) => i === 0 || m >= seen[i - 1])).toBe(true);
    expect(seen.every((m, k) => Math.abs(m - (AT + 14 + 0.1 * k)) < 1e-9)).toBe(true); // always the same bus, following its drift
  });
  it('an explicit choice stays; an empty or failed answer changes nothing; a row near the minute is its row', () => {
    const w = setup({ departMin: AT + 7, line: '16', headsign: 'Vinalesa' });
    w.tick(10, { rows: [row(AT + 14, 10), row(AT + 25, 10)], fix: atStop(10) });
    expect(w.departMin).toBe(AT + 7);
    const e = setup();
    e.tick(10, { rows: [], fix: atStop(10) });
    expect(e.departMin).toBe(AT + 7);
    const n = setup();
    n.tick(10, { rows: [row(AT + 8, 10)], fix: atStop(10) });
    expect(n.card).toMatchObject({ live: true, atMin: AT + 8 });
  });
  it('Metro is unchanged', () => {
    const w = makeWorld(journeyOf(legOf('metro', [AT + 7, AT + 30])));
    w.tick(0, { fix: atStop(0) });
    w.tick(10, { rows: [{ atMin: AT + 14, line: '16', headsign: 'Vinalesa' }], fix: atStop(10) });
    expect(w.departMin).toBe(AT + 7);
  });
});

describe('the identity step: ties, partial answers, two lines, midnight, no id churn', () => {
  it('followRow on a tie takes the first row; a sibling that is not nearer does not block it', () => {
    expect(followRow([{ atMin: 609 }, { atMin: 611 }], 610)).toMatchObject({ atMin: 609 });
    expect(followRow([{ atMin: 609 }, { atMin: 611 }], 610, [611])).toMatchObject({ atMin: 609 });
    expect(followRow([{ atMin: 612 }], 610, [612])).toBeNull(); // the sibling is the row
  });
  it('a partial answer (only the sibling left) keeps the hold on its minute', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 45])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 9, 0), row(AT + 20, 0)], fix: atStop(0) });
    w.tick(20, { rows: [row(AT + 9, 20)], fix: atStop(20) });
    expect(w.departMin).toBe(AT + 7);
    w.tick(40, { rows: [row(AT + 20, 40)], fix: atStop(40) });
    expect(w.departMin).toBe(AT + 7);
  });
  it('two Lines in one Leg with the same terminus and minute: the hold keeps its own Line', () => {
    const leg = { ...legOf('bus', [AT + 30]), lines: ['16', '18'] };
    const j = journeyOf(leg);
    const rows = [row(AT + 7, 0), row(AT + 7, 0, { line: '18' })];
    const out = liveJourney(j, { nowMin: AT, arrivals: { [arrivalsKey(leg)]: rows }, locked: { legIndex: 1, departMin: AT + 7, line: '18', headsign: 'Vinalesa', seenMs: T0, siblings: [] }, trip: { legIndex: 1, kind: 'board', since: AT } });
    expect(out.legs[1].departLine).toBe('18');
    const w = makeWorld(j);
    w.tick(0, { rows, fix: atStop(0) });
    w.tick(20, { rows: [row(AT + 7.2, 20, { line: '18' }), row(AT + 7.1, 20)], fix: atStop(20) });
    expect(w.s.held.line).toBe(w.leg.departLine);
    expect(w.marker.line).toBe(w.leg.departLine);
  });
  it('over midnight: minutes past 1440, and the newer-answer test is on wall ms', () => {
    const base = 1430;
    const w = makeTripWorld(journeyOf({ ...legOf('bus', [base + 60]), departMin: base + 60 }), { toMin: (ms) => base + (ms - T0) / 60000, toWall: (m) => T0 + (m - base) * 60000 });
    const r = (atMin, seen) => ({ atMin, line: '16', headsign: 'Vinalesa', seenMs: T0 + seen * 1000, targetMs: T0 + (atMin - base) * 60000 });
    w.tick(T0, { rows: [r(1437, 0), r(1450, 0)], fix: { p: STOP } });
    expect(w.departMin).toBe(1437);
    w.tick(T0 + 7 * 60000 + 25000, { rows: [r(1450, 445)], fix: { p: STOP } }); // 1444.4 past due, newer answer
    expect(w.departMin).toBe(1450);
    expect(w.marker.atMin).toBe(1450);
  });
  it('a card on a row-less hold and drifting rows make no new marker id on every poll', () => {
    const w = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 45])));
    w.tick(0, { rows: [row(AT + 7, 0), row(AT + 9, 0), row(AT + 20, 0)], fix: atStop(0) });
    const ids = new Set();
    for (let k = 1; k <= 12; k += 1) { w.tick(20 * k, { rows: [row(AT + 9 + 0.05 * k, 20 * k), row(AT + 20 + 0.1 * k, 20 * k)], fix: atStop(20 * k) }); ids.add(w.marker.id); }
    expect(ids.size).toBe(1); // row-less hold on AT+7 (not due before 7 min)
    const d = makeWorld(journeyOf(legOf('bus', [AT + 30, AT + 45])));
    d.tick(0, { rows: [row(AT + 12, 0)], fix: atStop(0) });
    const drift = new Set();
    for (let k = 1; k <= 15; k += 1) { d.tick(20 * k, { rows: [row(AT + 12 + 0.13 * k, 20 * k)], fix: atStop(20 * k) }); drift.add(d.marker.id); }
    expect(drift.size).toBe(1);
  });
});

describe('Preview: the card keeps its bus by the identity step while the user can catch it', () => {
  const legP = legOf('bus', [AT + 30, AT + 45]);
  const jP = journeyOf(legP);
  const ask = (hold, rows, { nowMin = AT + 6, far = 0 } = {}) => liveJourney(jP, { nowMin, origin: { coordinates: far ? away(far) : STOP }, arrivals: { [arrivalsKey(legP)]: rows }, previewHold: hold });
  const hold = { departMin: AT + 8, line: '16', headsign: 'Vinalesa', seenMs: T0, siblings: [AT + 14] };
  it('keeps the held bus although another row is now the first catchable one', () => {
    const rows = [row(AT + 7.8, 20), row(AT + 14, 20)]; // 7.8 is the held bus (drifted earlier), nothing earlier
    expect(ask(hold, rows).legs[1].departMin).toBe(AT + 7.8);
    const earlier = [row(AT + 6.5, 20), row(AT + 8, 20), row(AT + 14, 20)]; // a new earlier bus: the card stays on its own
    expect(ask(hold, earlier).legs[1].departMin).toBe(AT + 8);
    expect(ask(undefined, earlier).legs[1].departMin).toBe(AT + 6.5); // without the hold: the first catchable
  });
  it('never keeps a bus the user can no longer catch on foot: the next catchable one', () => {
    const rows = [row(AT + 8, 20), row(AT + 14, 20)];
    expect(ask(hold, rows, { far: 450 }).legs[1].departMin).toBe(AT + 14); // 450 m is about 5.4 min: the 8 is missed, the 14 is not
    expect(ask(hold, rows, { nowMin: AT + 8.1 }).legs[1].departMin).toBe(AT + 14);
  });
  it('a vanished bus is gone: the first catchable; a neighbour is not taken for it', () => {
    expect(ask(hold, [row(AT + 14, 40)]).legs[1].departMin).toBe(AT + 14);
    expect(ask({ ...hold, departMin: AT + 12, siblings: [AT + 14] }, [row(AT + 14, 40), row(AT + 30, 40)]).legs[1].departMin).toBe(AT + 14);
  });
  it('the list order does not use the hold: the ranking judges by the planned times', () => {
    const legB = { ...legOf('bus', [AT + 30, AT + 45]), from: { id: 'h1', name: 'h1', coordinates: STOP }, stopIds: ['h1', 'h9'] };
    const plan = { plannedAtMin: AT, journeys: [{ ...journeyOf(legP), id: 'A' }, { ...journeyOf(legB), id: 'B' }] };
    const arrivals = { [arrivalsKey(legP)]: [row(AT + 6.5, 20), row(AT + 8, 20)], [arrivalsKey(legB)]: [row(AT + 7.2, 20)] };
    const order = (previewHold) => liveJourneys(plan, (j) => ({ nowMin: AT + 6, origin: { coordinates: STOP }, arrivals, previewHold: j.id === 'A' ? previewHold : undefined })).map((j) => j.id);
    expect(order(undefined)).toEqual(['A', 'B']);
    expect(order(hold)).toEqual(['A', 'B']);
  });
  it('the list order and times do not use the hold', () => {
    const plan = { plannedAtMin: AT, journeys: [jP] };
    const rows = [row(AT + 7, 20), row(AT + 14, 20)];
    const a = liveJourneys(plan, () => ({ nowMin: AT + 6, origin: { coordinates: STOP }, arrivals: { [arrivalsKey(legP)]: rows }, previewHold: hold }));
    const b = liveJourneys(plan, () => ({ nowMin: AT + 6, origin: { coordinates: STOP }, arrivals: { [arrivalsKey(legP)]: rows } }));
    expect(a[0].totalMin).toBe(b[0].totalMin);
  });
  it('the hold is valid for its own plan and Journey only: another Journey or a re-plan starts afresh; on trip none', () => {
    const plan = {}; const state = { plan, journeyId: 'A', hold };
    expect(activePreviewHold(state, plan, 'A', null)).toBe(hold);
    expect(activePreviewHold(state, plan, 'B', null)).toBeUndefined();
    expect(activePreviewHold(state, {}, 'A', null)).toBeUndefined();
    expect(activePreviewHold(state, plan, 'A', 'A')).toBeUndefined();
    expect(activePreviewHold(null, plan, 'A', null)).toBeUndefined();
  });
  it('through the hook loop (world): a card on a bus that drifts and returns makes no new marker id', () => {
    const w = makeTripWorld(jP, { toMin: (ms) => AT + (ms - T0) / 60000, toWall, view: 'detail' });
    const ids = new Set();
    for (let k = 0; k < 12; k += 1) { const t = 20 * k; w.tick(T0 + t * 1000, { rows: [row(AT + 5.2 + 0.02 * k + (k % 2 ? 0.4 : 0), t), row(AT + 12, t)] }); ids.add(w.marker.id); }
    expect(ids.size).toBe(1);
  });
});

// #331 round two: when the last departure is truly gone, and who still boards it.
describe('the last departure and the Board step (#331)', () => {
  const last = (mode, at, over = {}) => ({ ...legOf(mode, [AT + at]), listEnds: true, ...over });
  const world = (leg, o = {}) => makeWorld({ ...journeyOf(leg), legs: [{ ...walkLeg, platformMin: o.platformMin ?? 0, minutes: o.walkMin ?? 0, exactMin: o.walkMin ?? 0 }, leg] }, { state: o.state });
  const farAway = (m) => ({ p: away(m), at: T0 });

  it('A: the last train is still due while the user is on the way: no note, and the clock does not board it', () => {
    const w = world(last('metro', 17), { state: INITIAL_TRIP, walkMin: 4, platformMin: 2 });
    w.tick(14 * 60, { fix: farAway(300) });
    expect(w.leg.noDeparture).toBe(true);
    expect(w.leg.serviceEnded).toBeUndefined();
    w.tick(17.2 * 60, { fix: farAway(300) });
    expect(w.leg.serviceEnded).toBe(true);
  });
  it('A: a last bus with no live row keeps the stop board grace before the note', () => {
    const w = world(last('bus', 7), { state: INITIAL_TRIP, walkMin: 8 });
    w.tick(8 * 60, { fix: farAway(400) });
    expect(w.leg.noDeparture).toBe(true);
    expect(w.leg.serviceEnded).toBeUndefined();
    w.tick(17.5 * 60, { fix: farAway(400) });
    expect(w.leg.serviceEnded).toBe(true);
  });
  it('B: arriving at the stop 0.8 min before the last train, with no GPS, boards it by the clock', () => {
    const w = world(last('metro', 17), { state: { ...INITIAL_TRIP, cur: 1, since: AT + 16.2 }, platformMin: 2 });
    w.tick(16.2 * 60);
    expect(w.leg.noDeparture).toBeUndefined();
    w.tick(17.1 * 60);
    expect(w.s.cur).toBe(2);
  });
  it('C: a last bus the user waited for (5 min late) leaves the feed: it boards by the clock when GPS is lost', () => {
    const w = world(last('bus', 7), { state: { ...INITIAL_TRIP, cur: 1, since: AT } });
    w.tick(0, { rows: [row(AT + 12, 0)], fix: atStop(0) });
    w.tick(13 * 60, { rows: [row(AT + 45, 780, { line: '17' })], fix: atStop(780) }); // the newer answer lists only another line
    expect(w.leg.noDeparture).toBeUndefined();
    w.tick(18 * 60, { fix: atStop(780) });
    expect(w.s.cur).toBe(1); // still within the 10 min after its live minute (12)
    w.tick(24 * 60, { fix: atStop(780) }); // GPS lost: the clock decides, 10 min after the live minute it was held on
    expect(w.s.cur).toBe(2);
  });
  it('F: a missed last Transfer waits at Board 2 with the note', () => {
    const a = legOf('metro', [AT + 5]);
    const b = { ...last('metro', 21), from: a.to };
    const j = { ...journeyOf(a), legs: [walkLeg, a, b] };
    const w = makeWorld(j, { state: { ...INITIAL_TRIP, cur: 3, since: AT + 23 } });
    for (let k = 0; k < 12; k += 1) w.tick((23 + k * 3) * 60);
    expect(w.s.cur).toBe(3);
    expect(w.live.legs[2].serviceEnded).toBe(true);
  });
  it('F: a list that is cut (listEnds false) has no note', () => {
    const w = world(last('metro', 7, { listEnds: false }), { state: { ...INITIAL_TRIP, cur: 1, since: AT + 9 } });
    w.tick(10 * 60);
    expect(w.leg.noDeparture).toBe(true);
    expect(w.leg.serviceEnded).toBeUndefined();
  });
});

// #331 round three: the Walk step and the hold judge the last departure the same way as the Board.
describe('the last departure on the Walk step and after a hold (#331)', () => {
  const metro = (at) => ({ ...legOf('metro', [AT + at]), listEnds: true });
  const walkWorld = (leg) => makeWorld({ ...journeyOf(leg), legs: [{ ...walkLeg, platformMin: 2, minutes: 4, exactMin: 4 }, leg] }, { state: INITIAL_TRIP });
  const lostAt = (w, atMin, m, to) => {
    w.tick((atMin - AT) * 60, { fix: { p: away(m), at: T0 + (atMin - AT) * 60000 } });
    for (let t = atMin + 0.5; t <= to; t += 0.5) w.tick((t - AT) * 60);
  };
  it('P1: the fix is lost 80 m from the entrance a little before the last train: the clock boards it', () => {
    const w = walkWorld(metro(17));
    lostAt(w, AT + 14.5, 80, AT + 17.2);
    expect(w.leg.noDeparture).toBeUndefined();
    expect(w.s.cur).toBe(2);
  });
  it('P1: the fix is lost where the user arrives after the last train left: it never boards', () => {
    const w = walkWorld(metro(17));
    lostAt(w, AT + 16.5, 80, AT + 25);
    expect(w.leg.noDeparture).toBe(true);
    expect(w.s.cur).toBeLessThan(2);
  });
  it('P2: a last bus held 12 min late and then gone: good GPS at the stop keeps the wait counting from its live minute', () => {
    const w = makeWorld(journeyOf({ ...legOf('bus', [AT + 20]), listEnds: true }), { state: { ...INITIAL_TRIP, cur: 1, since: AT + 10 } });
    const atStop = (t) => ({ p: STOP, at: T0 + t * 1000 });
    for (let t = 10; t <= 32; t += 0.5) w.tick(t * 60, { rows: [row(AT + 32, t * 60)], fix: atStop(t * 60) });
    w.tick(32.6 * 60, { rows: [row(AT + 70, 32.6 * 60, { line: '17' })], fix: atStop(32.6 * 60) }); // its row left; a newer answer lists only another line
    w.tick(32.9 * 60, { fix: atStop(32.9 * 60) });
    expect(w.s.cur).toBe(1);
    w.tick(42.5 * 60, { fix: atStop(42.5 * 60) });
    expect(w.s.cur).toBe(2);
  });
  it('S2: a timetable-only bus still inside its grace keeps the note off, though a later live bus has passed', () => {
    const leg = { ...legOf('bus', [AT + 7]), lines: ['16', '17'], listEnds: true };
    const live = liveJourney(journeyOf(leg), { nowMin: AT + 9.5, origin: { coordinates: STOP }, arrivals: { [arrivalsKey(leg)]: [row(AT + 9, 0, { line: '17' })] }, trip: { legIndex: 1, kind: 'board', since: AT + 9.4 } }).legs[1];
    expect(live.noDeparture).toBe(true);
    expect(live.serviceEnded).toBeUndefined();
  });
});
