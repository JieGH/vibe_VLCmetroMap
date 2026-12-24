// The Live Journey (#173): a planned Journey merged with live Arrivals, the user's position and walking pace.
// Pure: the caller supplies the clock, the position and the arrivals. Never mutates its input.
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { walkTo, NEAR_STOP_M } from './walkPace';
import { NEAR_BOARD_M, STALE_FIX_MS, wokeAt } from './tripDot';
import { getDistance } from '../../utils/geoUtils';
import { journeyScore, sameStopMin } from './journeyScore';
import { plannedDeparture } from './journeyShape';
import { sameTerminus } from './terminusName';
import { isBusLeg, isRenfe, isStationMode } from './legMode';
import { SERVICE_END_GRACE_MIN } from '../stationTimetable';

/** Key of a Ride Leg's boarding stop in the `arrivals` map. */
export const arrivalsKey = (leg) => `${leg.mode}:${leg.from.id}`;

// A locked departure follows its live update only when the live list has one this close to it.
export const LOCK_MATCH_MIN = 3;

// A timetable row this close after live coverage is the same vehicle: live drifts off the timetable, buses more than trains.
const MERGE_MARGIN_MIN = { metro: 2, bus: 3, metrobus: 3 };
const SAME_VEHICLE_MIN = 0.5; // two live rows of one line and terminus this close are one vehicle
export const ROW_ENDED_MIN = 20 / 60; // a row is over this long past due: the limit estimateBus and the bus marker use (20 s)

// Renfe (#237): a live row belongs to the departure of the same train number (the departure carries the first of a merged twin), not by terminus.
// A passed train leaves the list, a delayed one moves, an unmatched one stays scheduled, a cancelled one stays listed and flagged (#288) until a row says it runs again.
// A cancelled row is of today: a departure of the same number a day later is far from its minute, so it is not matched.
const mergeRenfe = (leg, live) => {
  const by = new Map(live.map((r) => [r.number, r]));
  return leg.departures.filter((d) => !by.get(d.number)?.passed).map((d) => {
    const r = by.get(d.number);
    if (r?.cancelled) return Math.abs(r.atMin - d.atMin) <= LOCK_MATCH_MIN ? { ...d, cancelled: true } : d;
    return r ? { ...d, cancelled: undefined, ...(r.live && { atMin: r.atMin, live: true }), ...(r.platform && { platform: r.platform }) } : d;
  }).sort((a, b) => a.atMin - b.atMin);
};

/**
 * Live departures replace the timetable ones they cover, per Line and terminus: a timetable row goes when it is
 * within the margin of the latest live row for its terminus. The feed sometimes labels a train with another terminus, so a
 * live row with no train of its own nearby also takes the nearest train of its Line: one row, one train. Later timetable
 * departures stay. Lines with no live data keep the timetable. Rows of other Lines are not the Leg's.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {{atMin: number, line?: string, headsign?: string}[]} [live]
 */
export const mergeDepartures = (leg, live = []) => {
  if (isRenfe(leg.mode)) return mergeRenfe(leg, live);
  const margin = MERGE_MARGIN_MIN[leg.mode] ?? MERGE_MARGIN_MIN.bus;
  const rows = [];
  for (const d of live.filter((r) => leg.lines.includes(r.line)).sort((a, b) => a.atMin - b.atMin)) {
    if (!rows.some((r) => r.line === d.line && sameTerminus(r.headsign, d.headsign, d.line, leg.mode) && d.atMin - r.atMin <= SAME_VEHICLE_MIN)) rows.push(d);
  }
  const known = (line) => leg.departures.filter((t) => t.line === line).map((t) => t.headsign);
  // A live headsign matching no timetable headsign of its line covers the whole line.
  const covers = (r, t) => sameTerminus(r.headsign, t.headsign, r.line, leg.mode) || !known(r.line).some((h) => sameTerminus(h, r.headsign, r.line, leg.mode));
  const covered = (t) => t.atMin <= margin + Math.max(-Infinity, ...rows.filter((r) => r.line === t.line && covers(r, t)).map((r) => r.atMin));
  const kept = new Set(leg.departures.filter((t) => !covered(t)));
  const take = (r, free) => {
    const t = [...free].filter((x) => x.line === r.line && Math.abs(x.atMin - r.atMin) <= margin)
      .reduce((best, x) => (!best || Math.abs(x.atMin - r.atMin) < Math.abs(best.atMin - r.atMin) ? x : best), null);
    free.delete(t);
    return t;
  };
  const trains = new Set(leg.departures);
  const strays = rows.filter((r) => {
    const own = take(r, new Set([...trains].filter((t) => sameTerminus(t.headsign, r.headsign, r.line, leg.mode))));
    trains.delete(own);
    return !own;
  });
  strays.forEach((r) => take(r, kept));
  return [...kept, ...rows.map((d) => ({ ...d, live: true }))].sort((a, b) => a.atMin - b.atMin);
};

// The stop's live rows of the Leg's own Lines, in the direction it rides.
const rowsOf = (leg, rows = []) => rows.filter((r) => leg.lines.includes(r.line) && (isRenfe(leg.mode) // Renfe rows join by train number
  || [...leg.departures.filter((d) => d.line === r.line).map((d) => d.headsign), leg.headsign].some((h) => sameTerminus(h, r.headsign, r.line, leg.mode))));

// Nearest to `min` within LOCK_MATCH_MIN, the first on a tie.
const nearestWithinLock = (list, min) => list
  .filter((d) => Math.abs(d.atMin - min) <= LOCK_MATCH_MIN)
  .reduce((best, d) => (!best || Math.abs(d.atMin - min) < Math.abs(best.atMin - min) ? d : best), null);
// Same Line and terminus as `id`; a live row can lack its headsign, so none given matches by Line.
const matching = (list, id, mode) => list.filter((d) => d.line === id.line && (id.headsign == null || sameTerminus(d.headsign, id.headsign, id.line, mode)));

/** The same Line and terminus: one bus, or the next of its kind. */
export const sameBus = (a, b) => a.line === b.line && sameTerminus(a.headsign, b.headsign, a.line);

/**
 * The one identity step of the Board card and the bus marker: the row of the answer that is the bus last followed at `atMin`.
 * The nearest row within LOCK_MATCH_MIN, unless a sibling (another row of the answer before) is nearer to it than the bus
 * was: then the followed bus vanished and the row is its neighbour. null: no row.
 * @param {{atMin: number}[]} rows rows of one Line and terminus
 * @param {number} atMin where the followed bus was
 * @param {number[]} [siblings] the other rows of that bus's answer
 */
export const followRow = (rows, atMin, siblings = []) => {
  const hit = nearestWithinLock(rows, atMin);
  return hit && !siblings.some((x) => Math.abs(x - hit.atMin) < Math.abs(atMin - hit.atMin)) ? hit : null;
};

/** The minutes of the other live rows of `d`'s bus in its own answer. */
export const siblingsOf = (departures, d) => (d.live && d.seenMs != null
  ? departures.filter((x) => x.live && x.seenMs === d.seenMs && x !== d && sameBus(x, d)).map((x) => x.atMin)
  : []);

/** The hold of a Leg's current departure (the shape `locked` and `previewHold` take), or null when the Leg plans on none. */
export const holdOf = (leg) => {
  const d = plannedDeparture(leg);
  return d ? { departMin: d.atMin, line: d.line, headsign: d.headsign, ...(d.seenMs != null && { seenMs: d.seenMs }), siblings: siblingsOf(leg.departures, d) } : null;
};

/**
 * Leg 0, a walk to a train: its fix was lost near the stop (#330, a Metro entrance), so the clock may end it. Needs a last good fix within NEAR_BOARD_M of the
 * stop and stale, and no reason to think the user is elsewhere: the app is not just awake from a sleep (it waits STALE_FIX_MS for a fix) and the latest fix,
 * whatever its age and accuracy, does not put the user clearly outside NEAR_BOARD_M. A very inaccurate fix (underground) puts nobody outside.
 */
const lostNearStop = (journey, trip, { nowMin, origin }) => {
  const stop = journey.legs[0].to.coordinates;
  const train = journey.legs[1]?.type === 'ride' && isStationMode(journey.legs[1].mode);
  if (!train || !stop || !trip.fix) return false;
  const staleMin = STALE_FIX_MS / 60000;
  const woke = wokeAt(trip, nowMin);
  return nowMin - trip.fix.min > staleMin && getDistance(trip.fix.p, stop) <= NEAR_BOARD_M
    && !(woke != null && nowMin - woke < staleMin)
    && !(origin?.coordinates && getDistance(origin.coordinates, stop) - (origin.accuracy ?? 0) > NEAR_BOARD_M);
};

// Service is over for a Leg: every departure of its list is cancelled or has passed (a bus with no live row keeps the stop board's grace, SERVICE_END_GRACE_MIN).
const ended = (departures, leg, nowMin) => departures.every((d) => {
  const grace = isBusLeg(leg) && !d.live ? SERVICE_END_GRACE_MIN : 0;
  return d.cancelled || d.atMin + grace <= nowMin;
});

/**
 * Re-time a Journey for where the user is and what is live.
 * - The first walk is recomputed from `origin` at `paceMps` (on a trip to a train, from its last good fix once that fix was lost at the stop, #330).
 * - The first Ride Leg plans on the first Catchable Departure (reachable with the remaining walk, platform time
 *   included); earlier ones are flagged `missed`. `locked` keeps a departure the user is already waiting
 *   at, whatever the position says (liveJourney does not detect boarding: the trip state, tripProgress, tells it which Leg is boarded).
 * - Later Legs shift: each plans on the first departure after the previous Leg's end plus the walk, or the platform time, between.
 * @param {import('./journeyShape').Journey} journey
 * @param {object} ctx
 * @param {number} ctx.nowMin Service-day minutes.
 * @param {{coordinates: [number, number]}} [ctx.origin] Where the user is now.
 * @param {number} [ctx.paceMps]
 * @param {Record<string, {atMin: number, line?: string, headsign?: string}[]>} [ctx.arrivals] By arrivalsKey: every live row of the stop.
 * @param {{legIndex?: number, departMin: number, line?: string, headsign?: string}} [ctx.locked] The locked departure (of Leg `legIndex`; none given: whichever Leg is boarded): matched first by Line and terminus within LOCK_MATCH_MIN.
 * @param {{departMin: number, line?: string, headsign?: string}} [ctx.chosen] The departure the user picked for the first Ride Leg: used when
 *   catchable and within LOCK_MATCH_MIN of a listed row of that Line and terminus, else the first catchable. Earlier departures are not flagged missed because of it.
 * @param {{departMin: number, line?: string, headsign?: string, seenMs?: number, siblings?: number[]}} [ctx.previewHold] Preview only (no `trip`): the departure the first bus Ride Leg showed last (holdOf), kept by the identity step while the user can still catch it, so the card does not flip between two buses on every answer.
 * @param {number} [ctx.originAgeMin] Minutes since the `origin` fix (0 = fresh). The first walk is shortened by this age, as
 *   the user is assumed to keep walking at pace during a GPS gap: `minutes = platformMin + max(0, walkMinutes - originAgeMin)`.
 *   `origin.accuracy` (metres) tells a weak fix that puts the user clearly away from the stop (see `ctx.trip`).
 * @param {number} [ctx.plannedAtMin] Only to rank: the first walk ends when the plan said, so a departure is missed once it has left, not by position.
 * @param {{legIndex: number, kind: 'walk'|'board'|'ride', departMin?: number|null, since?: number|null, missed?: Record<number, number>, fix?: {p: [number, number], min: number}, tick?: number|null, woke?: number|null}} [ctx.trip] The trip's current step (tripOf). Legs before it stay as planned; a current Walk after Leg 0 is
 *   re-timed from `fix`, the last good fix (its place and service-day minute), and without one runs on its planned minutes from `since`;
 *   Leg 0 is re-timed the same way only when it walks to a Metro or Renfe stop and its fix was lost near it (lostNearStop, #330: stale, within NEAR_BOARD_M, the app not just awake from a sleep (`tick`, `woke`), the latest fix not clearly outside NEAR_BOARD_M); at a Board the user is already at the stop since `since` (`locked` for that Leg holds its departure); the Leg being ridden runs on the effective
 *   departure `departMin` and keeps the "missed" note it boarded with (`missed`, by Leg), and the Legs after it follow. Without `trip` the first walk and the first Ride Leg are the live ones.
 * @returns {import('./journeyShape').Journey} `stale: true` when a Leg has `noDeparture`: re-plan from the current fix.
 */
export const liveJourney = (journey, { nowMin, origin, paceMps = WALKING_SPEED_MPS, arrivals = {}, locked, chosen, originAgeMin = 0, plannedAtMin, trip, previewHold } = {}) => {
  let clock = nowMin; // when the user is ready for the next Leg
  let firstRide = true;
  const legs = journey.legs.map((leg, i) => {
    const current = trip && i === trip.legIndex;
    if (trip && i < trip.legIndex) { // already done: as planned
      if (leg.type === 'ride') firstRide = false;
      clock = leg.type === 'ride' ? leg.arriveMin : clock + leg.minutes;
      return trip.missed?.[i] == null ? leg : { ...leg, missedMin: trip.missed[i] };
    }
    if (current) clock = trip.kind === 'board' ? trip.since ?? nowMin : nowMin; // at a Board: from when the user got to the stop
    if (leg.type === 'walk') {
      let w = leg;
      // After Leg 0 a current walk runs from its last good fix, at the time of that fix; with none, as planned from when the step began. The clock can then end it.
      // Leg 0 does the same when its fix was lost at the stop of a train (#330), or the clock could never end it.
      const fromFix = current && (i > 0 || lostNearStop(journey, trip, { nowMin, origin }));
      const last = fromFix ? trip.fix : null;
      if (fromFix) clock = last ? last.min : trip.since ?? nowMin;
      const here = leg.to.coordinates && (i === 0 && !fromFix ? origin?.coordinates : last?.p); // a stop can have no coordinates
      if (here) {
        w = { ...leg, ...walkTo(here, leg.to.coordinates, paceMps, leg.platformMin, leg) };
        // An old fix: the user kept walking since.
        if (i === 0 && originAgeMin > 0 && !fromFix) {
          const plat = leg.platformMin ?? 0;
          w = { ...w, minutes: plat + Math.max(0, w.minutes - plat - originAgeMin), exactMin: plat + Math.max(0, w.exactMin - plat - originAgeMin) };
        }
      }
      // Catchability uses the exact walk, and at the stop only the platform time: the shown minutes round up and would miss a bus that is just arriving.
      const atStop = here && getDistance(here, leg.to.coordinates) <= NEAR_STOP_M;
      const walkMin = atStop ? w.platformMin : w.exactMin ?? w.minutes;
      clock = i === 0 && plannedAtMin != null ? Math.max(clock, plannedAtMin + walkMin) : clock + walkMin;
      return w;
    }
    const before = journey.legs[i - 1];
    if (before?.type === 'ride') clock += sameStopMin(leg);
    else if (current && trip.kind === 'board') clock += before?.platformMin ?? 0; // to the platform
    const departures = mergeDepartures(leg, rowsOf(leg, arrivals[arrivalsKey(leg)]));
    // The held departure (Board step): its row by the shared identity step. A bus is gone when its row is lacking in a newer answer of the
    // stop and it is past due; a fetch that failed or came back empty is no such answer, so that bus is not a departed one. A bus held on
    // its timetable minute (no row yet) is gone once past due when the feed shows a later bus of its Line and terminus.
    const lockedHere = Boolean((trip ? current && trip.kind === 'board' : firstRide) && locked?.departMin != null && (locked.legIndex ?? i) === i);
    const heldRow = lockedHere ? followRow(matching(departures, locked, leg.mode), locked.departMin, locked.siblings) : null;
    const heldGone = lockedHere && (heldRow?.cancelled || (!heldRow && nowMin > locked.departMin + ROW_ENDED_MIN && (locked.seenMs != null // a Cancelled Train is gone at once (#288)
      ? (arrivals[arrivalsKey(leg)] ?? []).some((r) => r.seenMs > locked.seenMs)
      : isBusLeg(leg) && departures.some((d) => d.live && d.seenMs != null && d.atMin > locked.departMin && sameBus(d, locked)))));
    // A hold made on a timetable minute (bus, no live row ever, not the user's choice) is provisional: the first live answer of its Line and
    // terminus with no row that matches it hands the hold to the Journey's catchable departure; from then on the identity rules above apply.
    const explicit = chosen?.departMin != null && Math.abs(locked?.departMin - chosen.departMin) <= LOCK_MATCH_MIN;
    const heldReplaced = lockedHere && !heldRow && isBusLeg(leg) && locked.seenMs == null && !explicit
      && departures.some((d) => d.live && d.seenMs != null && sameBus(d, locked));
    let departMin;
    let picked = false; // the departure is the user's own choice
    let missedBefore; // departures before this are missed
    let departure; // the departure object the Leg plans on
    let noDeparture = false; // none to catch: the trip never boards this Leg by the clock
    if (current && trip.kind === 'ride') { // being ridden: on the effective departure, whatever the list says
      departure = nearestWithinLock(departures, trip.departMin ?? leg.departMin);
      departMin = trip.departMin ?? leg.departMin;
      missedBefore = departMin;
      picked = true; // not missed: the user is on it
    } else if (lockedHere && !heldGone && !heldReplaced) {
      departure = heldRow ?? undefined; // none: the bus is counted down on its last minute
      departMin = departure ? departure.atMin : locked.departMin;
      missedBefore = departMin;
      picked = chosen?.departMin != null && Math.abs(departMin - chosen.departMin) <= LOCK_MATCH_MIN; // the lock holds the user's choice
    } else {
      const handedOver = (d) => heldGone && d.atMin <= locked.departMin; // the gone bus and anything before it
      const catchable = departures.find((d) => d.atMin >= clock && !d.cancelled && !handedOver(d)); // a gone bus hands over to the next departure
      // On the Walk before it and at a Board only the arrival at the stop counts: a departure still due then prevents noDeparture, platform or transfer time or not.
      // A departure held while it was catchable and then gone (not cancelled) keeps the clock, so a user who boarded it without GPS is not stuck.
      const keepsHold = heldGone && !heldRow?.cancelled;
      const walking = trip?.legIndex === i - 1 && before.type === 'walk';
      const due = current && trip.kind === 'board' ? trip.since ?? nowMin : walking ? clock - (before.platformMin ?? 0) : clock;
      noDeparture = !departures.some((d) => d.atMin >= due && !d.cancelled && !handedOver(d)) && !keepsHold;
      const pick = firstRide && chosen?.departMin != null ? nearestWithinLock(matching(departures, chosen, leg.mode).filter((d) => d.atMin >= clock && !d.cancelled), chosen.departMin) : null;
      picked = pick != null;
      const kept = !trip && firstRide && previewHold && isBusLeg(leg) ? followRow(matching(departures, previewHold, leg.mode), previewHold.departMin, previewHold.siblings) : null;
      departure = pick ?? (kept && kept.atMin >= clock ? kept : null) ?? catchable ?? departures.findLast((d) => !d.cancelled) ?? departures.at(-1); // the kept bus only while it is catchable on foot
      departMin = departure?.atMin ?? Math.max(leg.departMin, clock);
      if (keepsHold && !catchable) { departure = undefined; departMin = locked.departMin; } // the gone bus keeps its own minute: the wait counts from it
      missedBefore = catchable ? catchable.atMin : clock; // none catchable: every listed one is missed
    }
    firstRide = false;
    const next = {
      ...leg,
      departMin,
      departLine: departure?.line ?? leg.departLine,
      departHeadsign: departure?.headsign ?? leg.departHeadsign,
      arriveMin: departMin + (leg.arriveMin - leg.departMin),
      ...(noDeparture && { noDeparture }),
      ...(noDeparture && leg.listEnds && ended(departures, leg, nowMin) && { serviceEnded: true }),
      departures: departures.map((d) => ({ ...d, missed: d.atMin < missedBefore })),
    };
    // missedMin: the promised time, only when its departure really left; a slipped or chosen-later train is not missed.
    const left = departures.some((d) => !d.cancelled && d.atMin < clock && d.atMin >= leg.departMin - LOCK_MATCH_MIN && d.atMin !== departMin); // not the one the user waits for
    if (!picked && left && leg.departMin < clock && leg.departMin < departMin) next.missedMin = leg.departMin;
    if (current && trip.kind === 'ride' && trip.missed?.[i] != null) next.missedMin = trip.missed[i]; // the note of the boarding stays
    const planned = plannedDeparture(next);
    if (planned?.line) next.headsign = planned.headsign ?? leg.headsign;
    clock = next.arriveMin;
    return next;
  });
  const ride = legs.find((l) => l.type === 'ride');
  const walkMetres = legs.reduce((sum, l) => sum + (l.type === 'walk' ? l.metres : 0), 0);
  const arriveMin = clock;
  const leaveMin = ride ? ride.departMin - (legs[0].type === 'walk' ? legs[0].minutes : 0) : journey.leaveMin;
  return { ...journey, legs, leaveMin, arriveMin, totalMin: Math.round(arriveMin - nowMin), walkMetres, ...(legs.some((l) => l.noDeparture) && { stale: true }) };
};

// Lowest score first: live times can overtake the plan's order. Stable, so a tie keeps the plan's order.
// A stale Journey shows a departure that is gone: last. `ranks` are the Journeys to judge by, in the same order.
export const byScore = (journeys, ranks = journeys) => journeys.map((j, i) => ({ j, stale: Boolean(ranks[i].stale), score: journeyScore(ranks[i]) }))
  .sort((a, b) => a.stale - b.stale || a.score - b.score)
  .map(({ j }) => j);

/**
 * The plan's Journeys, live and ranked. They show the walk from where the user is, but rank by the planned one:
 * GPS noise, pace and the age of the fix must not reorder them.
 * @param {import('./journeyShape').JourneyPlan} plan
 * @param {(journey: import('./journeyShape').Journey) => object} ctxOf liveJourney's ctx for a Journey
 */
export const liveJourneys = ({ journeys, plannedAtMin }, ctxOf) => byScore(
  journeys.map((j) => liveJourney(j, ctxOf(j))),
  journeys.map((j) => liveJourney(j, { ...ctxOf(j), origin: undefined, plannedAtMin, trip: undefined, previewHold: undefined })),
);
