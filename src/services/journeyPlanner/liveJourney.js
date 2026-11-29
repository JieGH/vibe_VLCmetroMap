// The Live Journey (#173): a planned Journey merged with live Arrivals, the user's position and walking pace.
// Pure: the caller supplies the clock, the position and the arrivals. Never mutates its input.
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { walkTo } from './walkPace';
import { journeyScore, sameStopMin } from './journeyScore';
import { plannedDeparture, sameTerminus } from './journeyShape';

/** Key of a Ride Leg's boarding stop in the `arrivals` map. */
export const arrivalsKey = (leg) => `${leg.mode}:${leg.from.id}`;

// A locked departure follows its live update only when the live list has one this close to it.
const LOCK_MATCH_MIN = 3;

// A timetable row this close after live coverage is the same vehicle: live runs a little off the timetable (a bus up to 3 min early).
// Buses drift more than trains.
const MERGE_MARGIN_MIN = { metro: 2, bus: 3 };
const SAME_VEHICLE_MIN = 0.5; // two live rows of one line and terminus this close are one vehicle

/**
 * Live departures replace the timetable ones they cover, per Line and terminus: a timetable row goes when it is
 * within the margin of the latest live row for its terminus. The feed sometimes labels a train with another terminus, so a
 * live row with no train of its own nearby also takes the nearest train of its Line: one row, one train. Later timetable
 * departures stay. Lines with no live data keep the timetable. Rows of other Lines are not the Leg's.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {{atMin: number, line?: string, headsign?: string}[]} [live]
 */
export const mergeDepartures = (leg, live = []) => {
  const margin = MERGE_MARGIN_MIN[leg.mode] ?? MERGE_MARGIN_MIN.bus;
  const rows = [];
  for (const d of live.filter((r) => leg.lines.includes(r.line)).sort((a, b) => a.atMin - b.atMin)) {
    if (!rows.some((r) => r.line === d.line && sameTerminus(r.headsign, d.headsign) && d.atMin - r.atMin <= SAME_VEHICLE_MIN)) rows.push(d);
  }
  const known = (line) => leg.departures.filter((t) => t.line === line).map((t) => t.headsign);
  // A live headsign matching no timetable headsign of its line covers the whole line.
  const covers = (r, t) => sameTerminus(r.headsign, t.headsign) || !known(r.line).some((h) => sameTerminus(h, r.headsign));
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
    const own = take(r, new Set([...trains].filter((t) => sameTerminus(t.headsign, r.headsign))));
    trains.delete(own);
    return !own;
  });
  strays.forEach((r) => take(r, kept));
  return [...kept, ...rows.map((d) => ({ ...d, live: true }))].sort((a, b) => a.atMin - b.atMin);
};

// The stop's live rows of the Leg's own Lines, in the direction it rides.
const rowsOf = (leg, rows = []) => rows.filter((r) => leg.lines.includes(r.line)
  && [...leg.departures.filter((d) => d.line === r.line).map((d) => d.headsign), leg.headsign].some((h) => sameTerminus(h, r.headsign)));

// Nearest to `min` within LOCK_MATCH_MIN, the first on a tie.
const nearest = (list, min) => list
  .filter((d) => Math.abs(d.atMin - min) <= LOCK_MATCH_MIN)
  .reduce((best, d) => (!best || Math.abs(d.atMin - min) < Math.abs(best.atMin - min) ? d : best), null);
// Same Line and terminus as `id` ({line, headsign}); with no line given, everything matches (as before).
const matching = (list, id) => (id?.line ? list.filter((d) => d.line === id.line && (id.headsign == null || sameTerminus(d.headsign, id.headsign))) : list);

/**
 * Re-time a Journey for where the user is and what is live.
 * - The first walk is recomputed from `origin` at `paceMps`.
 * - The first Ride Leg plans on the first Catchable Departure (reachable with the remaining walk, platform time
 *   included); earlier ones are flagged `missed`. `lockedDepartMin` keeps a departure the user is already waiting
 *   at, whatever the position says (a Live Journey does not detect boarding).
 * - Later Legs shift: each plans on the first departure after the previous Leg's end plus the walk, or the platform time, between.
 * @param {import('./journeyShape').Journey} journey
 * @param {object} ctx
 * @param {number} ctx.nowMin Service-day minutes.
 * @param {{coordinates: [number, number]}} [ctx.origin] Where the user is now.
 * @param {number} [ctx.paceMps]
 * @param {Record<string, {atMin: number, line?: string, headsign?: string}[]>} [ctx.arrivals] By arrivalsKey: every live row of the stop.
 * @param {number} [ctx.lockedDepartMin]
 * @param {{line?: string, headsign?: string}} [ctx.lockedDepart] Line and headsign of the locked departure: matched first within LOCK_MATCH_MIN.
 * @param {number} [ctx.chosenDepartMin] The departure the user picked for the first Ride Leg: used when catchable and within
 *   LOCK_MATCH_MIN of a listed one, else the first catchable. Earlier departures are not flagged missed because of it.
 * @param {{line?: string, headsign?: string}} [ctx.chosenDepart] Line and headsign of the choice: only a row of that Line and terminus matches.
 * @param {number} [ctx.originAgeMin] Minutes since the `origin` fix (0 = fresh). The first walk is shortened by this age, as
 *   the user is assumed to keep walking at pace during a GPS gap: `minutes = platformMin + max(0, walkMinutes - originAgeMin)`.
 * @param {number} [ctx.plannedAtMin] Only to rank: the first walk ends when the plan said, so a departure is missed once it has left, not by position.
 * @returns {import('./journeyShape').Journey} `stale: true` when a Leg has no catchable departure left: re-plan from the current fix.
 */
export const liveJourney = (journey, { nowMin, origin, paceMps = WALKING_SPEED_MPS, arrivals = {}, lockedDepartMin, lockedDepart, chosenDepartMin, chosenDepart, originAgeMin = 0, plannedAtMin } = {}) => {
  let clock = nowMin; // when the user is ready for the next Leg
  let firstRide = true;
  let stale = false; // some Ride Leg has no catchable departure left in its list (the plan is older than its departures)
  const legs = journey.legs.map((leg, i) => {
    if (leg.type === 'walk') {
      let w = leg;
      if (i === 0 && origin) {
        w = { ...leg, ...walkTo(origin.coordinates, leg.to.coordinates, paceMps, leg.platformMin, leg) };
        // The fix is old: the user kept walking since, so that part of the walk is already done.
        if (originAgeMin > 0) {
          const plat = leg.platformMin ?? 0;
          w = { ...w, minutes: plat + Math.max(0, w.minutes - plat - originAgeMin), exactMin: plat + Math.max(0, w.exactMin - plat - originAgeMin) };
        }
      }
      clock = i === 0 && plannedAtMin != null ? Math.max(clock, plannedAtMin + w.minutes) : clock + w.minutes;
      return w;
    }
    if (journey.legs[i - 1]?.type === 'ride') clock += sameStopMin(leg);
    const departures = mergeDepartures(leg, rowsOf(leg, arrivals[arrivalsKey(leg)]));
    let departMin;
    let picked = false; // the departure is the user's own choice
    let missedBefore; // departures before this are missed
    let departure; // the departure object the Leg plans on
    if (firstRide && lockedDepartMin != null) {
      departure = nearest(matching(departures, lockedDepart), lockedDepartMin) ?? nearest(departures, lockedDepartMin);
      departMin = departure ? departure.atMin : lockedDepartMin;
      missedBefore = departMin;
      picked = chosenDepartMin != null && Math.abs(departMin - chosenDepartMin) <= LOCK_MATCH_MIN; // the lock holds the user's choice
    } else {
      const catchable = departures.find((d) => d.atMin >= clock);
      if (!catchable) stale = true; // shown on the last listed departure, flagged missed, until the caller re-plans
      const pick = firstRide && chosenDepartMin != null ? nearest(matching(departures, chosenDepart).filter((d) => d.atMin >= clock), chosenDepartMin) : null;
      picked = pick != null;
      departure = pick ?? catchable ?? departures.at(-1);
      departMin = departure?.atMin ?? Math.max(leg.departMin, clock);
      missedBefore = catchable ? catchable.atMin : clock; // none catchable: every listed one is missed
    }
    firstRide = false;
    const next = {
      ...leg,
      departMin,
      departLine: departure?.line ?? leg.departLine,
      departHeadsign: departure?.headsign ?? leg.departHeadsign,
      arriveMin: departMin + (leg.arriveMin - leg.departMin),
      departures: departures.map((d) => ({ ...d, missed: d.atMin < missedBefore })),
    };
    // The time the Journey first promised, when it is no longer catchable.
    // Only a departure that really left (the planned train or its live replacement) counts; a train that slipped later, or a chosen later one, is not missed.
    const left = departures.some((d) => d.atMin < clock && d.atMin >= leg.departMin - LOCK_MATCH_MIN && d.atMin !== departMin); // not the one the user waits for
    if (!picked && left && leg.departMin < clock && leg.departMin < departMin) next.missedMin = leg.departMin;
    const planned = plannedDeparture(next);
    if (planned?.line) next.headsign = planned.headsign ?? leg.headsign;
    clock = next.arriveMin;
    return next;
  });
  const ride = legs.find((l) => l.type === 'ride');
  const walkMetres = legs.reduce((sum, l) => sum + (l.type === 'walk' ? l.metres : 0), 0);
  const arriveMin = clock;
  const leaveMin = ride ? ride.departMin - (legs[0].type === 'walk' ? legs[0].minutes : 0) : journey.leaveMin;
  return { ...journey, legs, leaveMin, arriveMin, totalMin: Math.round(arriveMin - nowMin), walkMetres, ...(stale && { stale }) };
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
  journeys.map((j) => liveJourney(j, { ...ctxOf(j), origin: undefined, plannedAtMin })),
);
