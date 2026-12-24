// Where the user is along a Journey on the On trip view (#173, #175 section 4, #186). Pure.
// A Live Journey on a trip infers boarding and alighting from the User Location (CONTEXT.md) and falls back to the clock when there is no good fix.
import { getDistance } from '../../utils/geoUtils';
import { NEAR_STOP_M } from './walkPace';
import { LOCK_MATCH_MIN, siblingsOf } from './liveJourney';
import { plannedDeparture } from './journeyShape';
import { NEAR_BOARD_M, STALE_FIX_MS, offsetAt, timetableIndex, lineIndex, projections, isGoodFix, wokeAt } from './tripDot';
import { legStopXY } from './journeyOverlay';
import { isBusLeg } from './legMode';

const FIX_KEEP_MS = 180000; // fix history kept
const LOOK_BACK_MS = 120000; // boarding motion looks this far back
const MOTION = { minGapMs: 20000, gainM: 150, mps: 3, straight: 0.6, supportM: 100, supporters: 3 };
const SEEN_M = 60; // further than this from the get-off stop, once seen, can be leaving it
const STAY_MS = 45000; // staying at the get-off stop this long is alighting
const LATE_MIN = 15; // a Ride lasts at most this long past boarding plus its ride time, whatever the fixes say
const TICK_KEEP_MIN = 0.25; // the tick is stored only when this old: ticks that change nothing return the same state
const HOLD_MIN = 10; // a bus is waited for at most this long past its departure; after a Ride, motion must start at the stop for this long (a phone that slept)
const MATCH_STOPS = 2; // a fix matches the line within this many stops of the previous one
const DEP_STEP_MIN = 0.5; // a new effective departure replaces the current one only when it differs by more than this
const ROUTE = { fixes: 3, spanMs: 8000, corridorM: 60, gainM: 150, fromIdx: 0.5 }; // on-route boarding: last 3 fixes over 8 s, within 60 m of the line, from halfway between its first two stops

// cur: current step; fixes: good fixes since the last Ride ended, oldest first ({p, at: wall ms, min: service-day minute}); far: furthest index reached on the Ride; dep: effective departure of the Ride; since: when the step began; held: the departure waited for at the Board step; seen: when the get-off stop was first seen; missed: the "Missed" notes of boarded Legs; tick: the minute of a recent tick (kept to TICK_KEEP_MIN, so a quiet tick returns the same state); woke: the minute the app last woke from a sleep (#330).
export const INITIAL_TRIP = { cur: 0, fixes: [], far: -1, dep: null, seen: null, since: null, held: null, missed: {} };

/** The steps: a Walk Leg is one step; a Ride Leg is Board then Ride. */
export const stepsOf = (journey) => journey.legs.flatMap((leg, legIndex) => (leg.type === 'walk' ? [{ kind: 'walk', legIndex }] : [{ kind: 'board', legIndex }, { kind: 'ride', legIndex }]));

/** What liveJourney needs of the trip state: the current step, the effective departure of the leg being ridden and the last good fix (since the last Ride ended). */
export const tripOf = (state, journey) => {
  const step = stepsOf(journey)[state.cur];
  return { legIndex: step?.legIndex ?? journey.legs.length, kind: step?.kind, departMin: state.dep, since: state.since, missed: state.missed, fix: state.fixes.at(-1), tick: state.tick, woke: state.woke };
};

/** The steps with their status, from the state. */
export const tripView = (state, journey) => {
  const steps = stepsOf(journey);
  return { steps: steps.map((s, i) => ({ ...s, status: i < state.cur ? 'done' : i === state.cur ? 'current' : 'next' })), current: state.cur, arrived: state.cur >= steps.length };
};

// Metres along the line (through the stops that have coordinates) at a fractional stop index.
const metresAt = (xy) => {
  const known = xy.map((c, i) => (c ? { i, c } : null)).filter(Boolean);
  const cum = known.reduce((a, p, n) => [...a, n ? a[n - 1] + getDistance(known[n - 1].c, p.c) : 0], []);
  return (idx) => {
    const n = Math.min(known.length - 2, Math.max(0, known.findLastIndex((p) => p.i <= idx)));
    return cum[n] + ((idx - known[n].i) / (known[n + 1].i - known[n].i)) * (cum[n + 1] - cum[n]);
  };
};

/**
 * Boarding motion: the user's recent good fixes run along the Ride Leg from its boarding stop like a vehicle: some window
 * of on-line fixes gained 150 m or more along the line at 3 m/s or more, the gain is at least 0.6 of the straight distance
 * moved (not a walker beside the line, not somebody going the other way) and 3 fixes back it (not one GPS spike).
 * Fixes are matched to the segment nearest the previous one, so a line that overlaps itself does not jump.
 * `fromStop`: the user must have been within NEAR_BOARD_M of the boarding stop (fixes are kept from the end of the last Ride, at most 3 min).
 * @returns {number|null} the latest fractional stop index of the run when moving, else null
 */
const boardingMotion = (leg, fixes, fromStop) => {
  const xy = legStopXY(leg);
  if (fromStop && xy[0] && !fixes.some((f) => getDistance(f.p, xy[0]) <= NEAR_BOARD_M)) return null;
  const metres = metresAt(xy);
  let prev = null;
  const on = fixes.map((f) => {
    const idx = lineIndex(xy, f.p, leg.mode, prev ?? 0, prev == null ? Infinity : MATCH_STOPS);
    if (idx != null) prev = idx;
    return { ...f, idx, m: idx == null ? 0 : metres(idx) };
  });
  const run = [];
  for (let i = on.length - 1; i >= 0 && on[i].idx != null && on.at(-1).at - on[i].at <= LOOK_BACK_MS; i -= 1) run.unshift(on[i]);
  const moving = run.some((a, i) => {
    const later = run.slice(i + 1);
    const gain = (b) => b.m - a.m;
    return later.some((b) => b.at - a.at >= MOTION.minGapMs && gain(b) >= MOTION.gainM && gain(b) / ((b.at - a.at) / 1000) >= MOTION.mps && gain(b) >= MOTION.straight * getDistance(a.p, b.p))
      && later.filter((b) => gain(b) >= MOTION.supportM).length >= MOTION.supporters;
  });
  return moving ? run.at(-1).idx : null;
};

/**
 * On-route boarding: the user is on the Ride Leg's line halfway from its first stop to its second or further, whatever the timetable or the speed says
 * (a bus came early or untracked; assume they are on it). The last 3 good fixes, in distinct times spanning 8 s, the latest not stale,
 * must each be within 60 m of the line (the 250 m of a bus's dot is too loose), at stop index 0.5 or further along, and more than 60 m from the boarding stop.
 * Fixes are matched to the candidate nearest the previous index, starting from the boarding stop, so a line that loops back or overlaps itself
 * near it does not put somebody standing there on the route.
 * `walking` (the Walk step): the fixes must also include one within 150 m of the boarding stop earlier than the run, and the user has gained
 * 150 m or more along the line since then, so somebody who starts further on and walks back to the stop never boards.
 * `fromStop`: as in boardingMotion.
 * @returns {number|null} the latest fractional stop index when on the route, else null
 */
const onRoute = (leg, fixes, wallMs, walking, fromStop) => {
  const xy = legStopXY(leg);
  const last = fixes.slice(-ROUTE.fixes);
  if (!xy[0] || last.length < ROUTE.fixes || wallMs - last.at(-1).at > STALE_FIX_MS || last.at(-1).at - last[0].at < ROUTE.spanMs || last.some((f, i) => i && f.at <= last[i - 1].at)) return null;
  if (fromStop && !fixes.some((f) => getDistance(f.p, xy[0]) <= NEAR_BOARD_M)) return null;
  let prev = 0;
  const idxs = fixes.map((f) => {
    const c = projections(xy, f.p).filter((q) => q.dist <= ROUTE.corridorM);
    const idx = c.length ? c.reduce((a, b) => (Math.abs(b.index - prev) < Math.abs(a.index - prev) ? b : a)).index : null;
    if (idx != null) prev = idx;
    return idx;
  });
  const first = fixes.length - ROUTE.fixes;
  const past = (f, i) => idxs[first + i] != null && idxs[first + i] >= ROUTE.fromIdx && getDistance(f.p, xy[0]) > ROUTE.corridorM;
  if (!last.every(past)) return null;
  const at = idxs.at(-1);
  if (walking) {
    const j = fixes.slice(0, first).findIndex((f) => getDistance(f.p, xy[0]) <= NEAR_BOARD_M); // the earliest: a walker leaving the 150 m ring has not gained 150 m from its last fix in it
    const metres = metresAt(xy);
    if (j < 0 || !(metres(at) - metres(idxs[j] ?? 0) >= ROUTE.gainM)) return null;
  }
  return at;
};

/**
 * One reducer for the trip. Steps never go back on their own; every transition that can fire does, until none does.
 * - Walk to a boarding stop: done within NEAR_STOP_M of it (any fix); or no good fix and the next departure has passed;
 *   or boarding motion, or being on the route (onRoute, after leaving the stop's 150 m), on that Ride (then straight to Ride). With a good fix elsewhere the clock does not complete it.
 * - Final walk: done within NEAR_STOP_M of the Destination; or no good fix and the arrival time has passed.
 * - A Leg with no catchable departure (`noDeparture`) is never boarded by the clock, from Walk or Board; boarding motion and being on the route still board it.
 * - Board: done on boarding motion, on being on the route halfway to its second stop or further (walker or standing, whatever the clock says) or when the departure has passed, except a bus whose good fix is still at the stop (and not nearer the get-off stop): that waits, at most 10 min.
 * - Ride: done once the get-off stop was seen (on the last stretch: a good fix within 40 m) and the user leaves it, or stays 45 s, or the arrival
 *   time has passed (a late vehicle moves it, see below), at most 15 min after boarding plus the ride time.
 * - Riding: a good on-line fix gives an effective departure (now minus the timetable offset), adopted when it moves by more than 0.5 min.
 * @param {typeof INITIAL_TRIP} state
 * @param {object} journey a live Journey
 * @param {{nowMin: number, wallMs: number, fix?: {position: [number, number]|null, accuracy?: number|null, fixAtMs?: number|null}|null}} ctx
 * @returns {typeof INITIAL_TRIP} `state` itself when nothing changed
 */
export const advanceTrip = (state, journey, { nowMin, wallMs, fix = null }) => {
  const steps = stepsOf(journey);
  const pos = fix?.position ?? null;
  const good = Boolean(pos && isGoodFix(fix, wallMs));
  let s = state;
  if (s.tick == null || nowMin - s.tick >= TICK_KEEP_MIN || nowMin < s.tick) s = { ...s, woke: wokeAt(s, nowMin), tick: nowMin };
  if (good && s.fixes.at(-1)?.at !== fix.fixAtMs) s = { ...s, fixes: [...s.fixes, { p: pos, at: fix.fixAtMs, min: nowMin }].filter((f) => fix.fixAtMs - f.at <= FIX_KEEP_MS) };
  const near = (place, m = NEAR_STOP_M) => Boolean(pos && place.coordinates) && getDistance(pos, place.coordinates) <= m;
  // Onto the Ride step `to`: its effective departure from where the run of fixes has the user on the line, else the planned one.
  const board = (to, leg, idx, depart = leg.departMin) => {
    const dep = idx == null ? depart : nowMin - offsetAt(leg, idx);
    // The fixes can show that the user is on the very departure the list called missed.
    const missed = leg.missedMin != null && dep - leg.missedMin > LOCK_MATCH_MIN ? { ...s.missed, [journey.legs.indexOf(leg)]: leg.missedMin } : s.missed;
    return { ...s, cur: to, far: -1, seen: null, since: nowMin, dep, missed };
  };
  const once = () => {
    const step = steps[s.cur];
    if (!step) return s;
    const leg = journey.legs[step.legIndex];
    const next = journey.legs[step.legIndex + 1];
    // After a Ride the vehicle can still be moving (a clock that let the user off early): that is not boarding the next one.
    const fromStop = journey.legs.slice(0, step.legIndex).some((l) => l.type === 'ride') && nowMin - (s.since ?? nowMin) < HOLD_MIN;
    const go = () => ({ ...s, cur: s.cur + 1, far: -1, dep: null, seen: null, since: nowMin });
    if (step.kind === 'walk') {
      if (!next) return near(leg.to) || (!good && nowMin >= journey.arriveMin) ? go() : s;
      const idx = boardingMotion(next, s.fixes, fromStop) ?? onRoute(next, s.fixes, wallMs, true, fromStop);
      if (idx != null) return board(s.cur + 2, next, idx);
      return near(next.from) || (!good && !next.noDeparture && nowMin >= next.departMin) ? go() : s;
    }
    if (step.kind === 'board') {
      // Hold the departure being waited for, so it does not slide to the next one on every tick. The hold moves with the row the card
      // matched to it (liveJourney's identity step, so a slowly delayed bus is kept) and takes the next departure when the bus is gone.
      const d = plannedDeparture(leg);
      const motion = () => boardingMotion(leg, s.fixes, fromStop) ?? onRoute(leg, s.fixes, wallMs, false, fromStop);
      // Nothing to catch (the last one left or is cancelled): only movement along the line boards. A hold taken now would make a gone departure catchable.
      if (leg.noDeparture) { const m = motion(); return m != null ? board(s.cur + 1, leg, m) : s; }
      const hold = { legIndex: step.legIndex, departMin: d?.atMin ?? leg.departMin, line: leg.departLine, headsign: leg.departHeadsign, ...(d?.seenMs != null && { seenMs: d.seenMs }), siblings: d ? siblingsOf(leg.departures, d) : [] };
      const h = s.held;
      if (h?.legIndex !== step.legIndex) return { ...s, held: hold };
      if (d && (h.departMin !== hold.departMin || h.seenMs !== hold.seenMs || (h.siblings ?? []).join() !== hold.siblings.join())) return { ...s, held: hold };
      const idx = motion();
      // A late bus: the user still at its stop has not boarded. The place is a fresh real reading (up to NEAR_BOARD_M accuracy, good or not: a phone
      // between buildings) or else the last good fix, which holds at most HOLD_MIN after its own time whatever the hand-overs of the departure.
      // Metro keeps the clock: platforms have poor fixes. With neither, the clock decides.
      const reading = pos && fix.fixAtMs != null && wallMs - fix.fixAtMs <= STALE_FIX_MS && (fix.accuracy == null || fix.accuracy <= NEAR_BOARD_M) ? pos : null;
      const lastGood = s.fixes.at(-1);
      const place = reading ?? lastGood?.p;
      const away = (c) => place && c && getDistance(place, c);
      const atStop = isBusLeg(leg) && away(leg.from.coordinates) <= NEAR_BOARD_M && !(away(leg.to.coordinates) <= NEAR_BOARD_M && away(leg.to.coordinates) < away(leg.from.coordinates));
      const expired = atStop && !reading && wallMs - lastGood.at > HOLD_MIN * 60000;
      const waiting = atStop && !expired && nowMin < leg.departMin + HOLD_MIN;
      // At the limit the clock boards now, not on a later bus a hand-over put ahead: the effective departure is the earlier of that bus and now.
      if (idx == null && expired && !waiting && leg.departMin > nowMin) return board(s.cur + 1, leg, null, nowMin);
      return idx != null || (nowMin >= leg.departMin && !waiting) ? board(s.cur + 1, leg, idx) : s;
    }
    // Riding: a good on-line fix gives the effective departure and the furthest index reached.
    const xy = legStopXY(leg);
    const last = leg.stopIds.length - 1;
    const dur = leg.arriveMin - leg.departMin;
    const dep = s.dep ?? leg.departMin;
    const at = (anchor, within) => lineIndex(xy, pos, leg.mode, anchor, within);
    const idx = good ? (at(s.far >= 0 ? s.far : timetableIndex(leg, nowMin), MATCH_STOPS + 1) ?? at(timetableIndex(leg, nowMin))) : null;
    const eff = idx == null ? null : nowMin - offsetAt(leg, idx);
    let r = s;
    if (idx != null) {
      const moved = { ...s, far: Math.max(s.far, idx), dep: Math.abs(eff - dep) > DEP_STEP_MIN ? eff : dep };
      if (moved.far !== s.far || moved.dep !== s.dep) r = moved;
    }
    // The get-off stop is seen at it (40 m: a red light 50 m short is not), only on the last stretch of the ride, for a route that
    // passes the stop before it loops back. A fix past the end of the line is on its last stop, so the clock below ends the Ride.
    const start = r.dep ?? dep;
    if (r.seen == null && good && near(leg.to) && r.far >= last - 1) r = { ...r, seen: wallMs };
    // Leaving it: further away than the fix before; coming to it is not.
    const before = s.fixes.at(-2)?.p;
    const left = good && !near(leg.to, SEEN_M) && before && leg.to.coordinates && getDistance(pos, leg.to.coordinates) > getDistance(before, leg.to.coordinates);
    const alighted = r.seen != null && (left || wallMs - r.seen >= STAY_MS);
    // Otherwise the clock: a good fix on the line moves the effective departure, so a late vehicle moves the arrival with it; just short
    // of the stop (a red light) at once, not in half-minute steps. The cap counts from
    // boarding, not from that departure, or a user standing still on the line would never be let go.
    const short = eff != null && near(leg.to, SEEN_M) && !near(leg.to);
    const capped = nowMin >= (r.since ?? start) + dur + LATE_MIN;
    // The walk after the Ride counts only what comes from now on: this fix stays only when good, so it is not added again.
    return alighted || capped || nowMin >= (short ? eff : start) + dur ? { ...go(), fixes: good ? s.fixes.slice(-1) : [] } : r;
  };
  // Every transition that can fire does; the loop ends because the current step only moves forward.
  for (let n = 0; n <= steps.length * 2; n += 1) {
    const moved = once();
    if (moved === s) break;
    s = moved;
  }
  return s;
};
