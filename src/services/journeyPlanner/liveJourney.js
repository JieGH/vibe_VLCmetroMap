// The Live Journey (#173): a planned Journey merged with live Arrivals, the user's position and walking pace.
// Pure: the caller supplies the clock, the position and the arrivals. Never mutates its input.
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { walkTo } from './walkPace';
import { journeyScore, sameStopMin } from './journeyScore';
import { plannedDeparture, sameTerminus } from './journeyShape';

// Lowest score first: live times can overtake the plan's order. Stable, so the plan's tie-breaks hold whatever GPS says of the walks.
// A stale Journey shows a departure that is gone: last.
export const byScore = (journeys) => [...journeys].sort((a, b) => Boolean(a.stale) - Boolean(b.stale) || journeyScore(a) - journeyScore(b));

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
 * within the margin of the latest live row for its terminus, or of any live row of its Line (the feed sometimes
 * labels a train with another terminus). Later timetable departures stay. Lines with no live data keep the timetable.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {{atMin: number, line?: string, headsign?: string}[]} [live]
 */
export const mergeDepartures = (leg, live = []) => {
  const margin = MERGE_MARGIN_MIN[leg.mode] ?? MERGE_MARGIN_MIN.bus;
  const rows = [];
  for (const d of [...live].sort((a, b) => a.atMin - b.atMin)) {
    if (!rows.some((r) => r.line === d.line && sameTerminus(r.headsign, d.headsign) && d.atMin - r.atMin <= SAME_VEHICLE_MIN)) rows.push(d);
  }
  const known = (line) => leg.departures.filter((t) => t.line === line).map((t) => t.headsign);
  // A live headsign matching no timetable headsign of its line covers the whole line.
  const covers = (r, t) => sameTerminus(r.headsign, t.headsign) || !known(r.line).some((h) => sameTerminus(h, r.headsign));
  const kept = leg.departures.filter((t) => {
    const same = rows.filter((r) => r.line === t.line);
    const coverage = Math.max(-Infinity, ...same.filter((r) => covers(r, t)).map((r) => r.atMin));
    return !(t.atMin <= coverage + margin || same.some((r) => Math.abs(r.atMin - t.atMin) <= margin));
  });
  return [...kept, ...rows.map((d) => ({ ...d, live: true }))].sort((a, b) => a.atMin - b.atMin);
};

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
 * @param {Record<string, {atMin: number, line?: string, headsign?: string}[]>} [ctx.arrivals] By arrivalsKey.
 * @param {number} [ctx.lockedDepartMin]
 * @param {{line?: string, headsign?: string}} [ctx.lockedDepart] Line and headsign of the locked departure: matched first within LOCK_MATCH_MIN.
 * @param {number} [ctx.chosenDepartMin] The departure the user picked for the first Ride Leg: used when catchable and within
 *   LOCK_MATCH_MIN of a listed one, else the first catchable. Earlier departures are not flagged missed because of it.
 * @param {{line?: string, headsign?: string}} [ctx.chosenDepart] Line and headsign of the choice: only a row of that Line and terminus matches.
 * @param {number} [ctx.originAgeMin] Minutes since the `origin` fix (0 = fresh). The first walk is shortened by this age, as
 *   the user is assumed to keep walking at pace during a GPS gap: `minutes = platformMin + max(0, walkMinutes - originAgeMin)`.
 * @returns {import('./journeyShape').Journey} `stale: true` when a Leg has no catchable departure left: re-plan from the current fix.
 */
export const liveJourney = (journey, { nowMin, origin, paceMps = WALKING_SPEED_MPS, arrivals = {}, lockedDepartMin, lockedDepart, chosenDepartMin, chosenDepart, originAgeMin = 0 } = {}) => {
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
      clock += w.minutes;
      return w;
    }
    if (journey.legs[i - 1]?.type === 'ride') clock += sameStopMin(leg);
    const departures = mergeDepartures(leg, arrivals[arrivalsKey(leg)]);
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
