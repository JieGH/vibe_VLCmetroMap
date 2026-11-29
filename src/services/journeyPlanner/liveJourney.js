// The Live Journey (#173): a planned Journey merged with live Arrivals, the user's position and walking pace.
// Pure: the caller supplies the clock, the position and the arrivals. Never mutates its input.
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { walkTo } from './walkPace';

/** Key of a Ride Leg's boarding stop in the `arrivals` map. */
// Fastest first: live times can overtake the plan's order. Stable, so the plan's tie-breaks (transfers, walk) hold.
export const byArrival = (journeys) => [...journeys].sort((a, b) => a.arriveMin - b.arriveMin);

export const arrivalsKey = (leg) => `${leg.mode}:${leg.from.id}`;

// A locked departure follows its live update only when the live list has one this close to it.
const LOCK_MATCH_MIN = 3;

/**
 * Live departures for a Line replace that Line's timetable departures up to the last live one;
 * later timetable departures stay. Lines with no live data keep the timetable.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {{atMin: number, line?: string, headsign?: string}[]} [live]
 */
export const mergeDepartures = (leg, live = []) => {
  const horizon = {};
  for (const d of live) horizon[d.line] = Math.max(horizon[d.line] ?? -Infinity, d.atMin);
  const kept = leg.departures.filter((d) => !(d.line in horizon) || d.atMin > horizon[d.line]);
  return [...kept, ...live.map((d) => ({ ...d, live: true }))].sort((a, b) => a.atMin - b.atMin);
};

/**
 * Re-time a Journey for where the user is and what is live.
 * - The first walk is recomputed from `origin` at `paceMps`.
 * - The first Ride Leg plans on the first Catchable Departure (reachable with the remaining walk, platform time
 *   included); earlier ones are flagged `missed`. `lockedDepartMin` keeps a departure the user is already waiting
 *   at, whatever the position says (a Live Journey does not detect boarding).
 * - Later Legs shift: each plans on the first departure after the previous Leg's end plus the walk between.
 * @param {import('./journeyShape').Journey} journey
 * @param {object} ctx
 * @param {number} ctx.nowMin Service-day minutes.
 * @param {{coordinates: [number, number]}} [ctx.origin] Where the user is now.
 * @param {number} [ctx.paceMps]
 * @param {Record<string, {atMin: number, line?: string, headsign?: string}[]>} [ctx.arrivals] By arrivalsKey.
 * @param {number} [ctx.lockedDepartMin]
 * @param {number} [ctx.chosenDepartMin] The departure the user picked for the first Ride Leg: used when catchable and within
 *   LOCK_MATCH_MIN of a listed one, else the first catchable. Earlier departures are not flagged missed because of it.
 * @param {number} [ctx.originAgeMin] Minutes since the `origin` fix (0 = fresh). The first walk is shortened by this age, as
 *   the user is assumed to keep walking at pace during a GPS gap: `minutes = platformMin + max(0, walkMinutes - originAgeMin)`.
 * @returns {import('./journeyShape').Journey} `stale: true` when a Leg has no catchable departure left: re-plan from the current fix.
 */
export const liveJourney = (journey, { nowMin, origin, paceMps = WALKING_SPEED_MPS, arrivals = {}, lockedDepartMin, chosenDepartMin, originAgeMin = 0 } = {}) => {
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
    const departures = mergeDepartures(leg, arrivals[arrivalsKey(leg)]);
    let departMin;
    let picked = false; // the departure is the user's own choice
    let missedBefore; // departures before this are missed
    if (firstRide && lockedDepartMin != null) {
      const near = departures.reduce((best, d) => (!best || Math.abs(d.atMin - lockedDepartMin) < Math.abs(best.atMin - lockedDepartMin) ? d : best), null);
      departMin = near && Math.abs(near.atMin - lockedDepartMin) <= LOCK_MATCH_MIN ? near.atMin : lockedDepartMin;
      missedBefore = departMin;
      picked = chosenDepartMin != null && Math.abs(departMin - chosenDepartMin) <= LOCK_MATCH_MIN; // the lock holds the user's choice
    } else {
      const catchable = departures.find((d) => d.atMin >= clock);
      if (!catchable) stale = true; // shown on the last listed departure, flagged missed, until the caller re-plans
      const pick = firstRide && chosenDepartMin != null
        ? departures.filter((d) => d.atMin >= clock && Math.abs(d.atMin - chosenDepartMin) <= LOCK_MATCH_MIN)
          .reduce((best, d) => (!best || Math.abs(d.atMin - chosenDepartMin) < Math.abs(best.atMin - chosenDepartMin) ? d : best), null)
        : null;
      picked = pick != null;
      departMin = (pick ?? catchable ?? departures.at(-1))?.atMin ?? Math.max(leg.departMin, clock);
      missedBefore = catchable ? catchable.atMin : clock; // none catchable: every listed one is missed
    }
    firstRide = false;
    const next = {
      ...leg,
      departMin,
      arriveMin: departMin + (leg.arriveMin - leg.departMin),
      departures: departures.map((d) => ({ ...d, missed: d.atMin < missedBefore })),
    };
    // The time the Journey first promised, when it is no longer catchable.
    // Only a departure that really left (the planned train or its live replacement) counts; a train that slipped later, or a chosen later one, is not missed.
    const left = departures.some((d) => d.atMin < clock && d.atMin >= leg.departMin - LOCK_MATCH_MIN && d.atMin !== departMin); // not the one the user waits for
    if (!picked && left && leg.departMin < clock && leg.departMin < departMin) next.missedMin = leg.departMin;
    const planned = next.departures.find((d) => d.atMin === departMin);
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
