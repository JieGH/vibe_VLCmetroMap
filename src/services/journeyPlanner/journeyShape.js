// Journey data shape (#171, #172, #173). The contract between the router (planJourney), the UI and the live layer.
// Terms follow CONTEXT.md "Journey Planning": a Journey is one Journey Option; a Leg is a Walk Leg or a Ride Leg.
//
// Times are minutes since midnight of the Service Day (`serviceDate`); they may pass 1440 for after-midnight
// service, as the timetable files do. Clock text is formatted at the edge, never stored.

/**
 * @typedef {[number, number]} LngLat
 */

/**
 * Where a Leg starts or ends.
 * - `station`: id is the GTFS `stop_id`, the timetable id space. It is NOT the live-arrivals id (paradas_api.json);
 *   the live layer (#173) maps it by name.
 * - `busStop`: id is the EMT `stopCode`, used both by the timetables and SAE.
 * - `user`: the Origin, the User Location fix. `pin`: a dropped-pin Destination.
 * @typedef {object} Place
 * @property {'user'|'station'|'busStop'|'pin'} kind
 * @property {string} [id]
 * @property {string} name
 * @property {LngLat} coordinates
 */

/**
 * One departure at a Ride Leg's boarding stop.
 * @typedef {object} Departure
 * @property {number} atMin Service-day minutes.
 * @property {boolean} live From live Arrivals (FGV / EMT SAE). False means timetable.
 * @property {string} [line] Which Line, when a Ride Leg has several (5 or 7).
 * @property {string} [headsign]
 * @property {boolean} [missed] Set by liveJourney: not catchable from where the user is now.
 */

/**
 * @typedef {object} WalkLeg
 * @property {'walk'} type
 * @property {Place} from
 * @property {Place} to
 * @property {number} metres Along the walk graph (walkRoute.js), else straight line x 1.3. liveJourney re-times it from the user's fix.
 * @property {number} [plannedMetres] `metres` as planned, kept when liveJourney re-times the Leg: walkTo carries its detour over, journeyScore counts it.
 * @property {number} minutes Walk time at the planning pace, plus platformMin.
 * @property {number} platformMin Added time to reach a Metro platform (2), else 0.
 */

/**
 * Aboard one or more Lines that serve the same boarding and alighting stops in the same direction.
 * @typedef {object} RideLeg
 * @property {'ride'} type
 * @property {'metro'|'bus'} mode
 * @property {string[]} lines e.g. ['5', '7'] or ['32']
 * @property {string} headsign Of the planned departure.
 * @property {Place} from Boarding stop.
 * @property {Place} to Alighting stop.
 * @property {string[]} stopIds Board to alight, inclusive, in the same id space as `from.id`.
 * @property {string[]} stopNames Same order as stopIds.
 * @property {number[]} [stopOffsets] Minutes after the departure at each stop, same order (the live layer reads the current stop from it).
 * @property {number} departMin The planned departure: the first Catchable Departure.
 * @property {string} departLine Line of the planned departure. With departHeadsign it identifies it (a Departure is atMin + line + headsign;
 *   two Lines can leave in the same minute).
 * @property {string} departHeadsign Headsign of the planned departure.
 * @property {number} arriveMin
 * @property {Departure[]} departures Next departures at the boarding stop, earliest first, the planned one included.
 * @property {boolean} [listEnds] The planner's list ran to the end of the service day (it was not cut at its length), so nothing follows its last row.
 * @property {boolean} [noDeparture] Live layer: no departure of the list can still be caught (it leaves before the user reaches the stop, or is cancelled), unless it was held while catchable and then gone from the feed; the clock never boards this Leg (#331). The Journey's `stale` follows it.
 * @property {boolean} [serviceEnded] Live layer: `noDeparture`, the list ran to the end of the day (`listEnds`) and every departure has passed or is cancelled: the Board card says End of service.
 */

/** @typedef {WalkLeg|RideLeg} Leg */

/**
 * One Journey (shown as one Journey Option).
 * @typedef {object} Journey
 * @property {string} id Stable across re-plans for the same Leg chain, e.g. 'w|metro:5,7:122>70|w'.
 * @property {Leg[]} legs
 * @property {number} leaveMin When to set off from the Origin.
 * @property {number} arriveMin
 * @property {number} totalMin arriveMin - plannedAtMin (what the user waits for, not just travel).
 * @property {number} transfers 0..2
 * @property {number} walkMetres Sum of the Walk Legs.
 */

/**
 * What planJourney(from, to, when) returns.
 * @typedef {object} JourneyPlan
 * @property {Place} origin
 * @property {Place} destination
 * @property {string} serviceDate 'YYYY-MM-DD'
 * @property {number} plannedAtMin "Now", in service-day minutes.
 * @property {'ok'|'walkOnly'|'noServiceNow'|'noJourney'} status
 *   walkOnly: within walking reach, or no Ride exists and the walk takes up to 120 min; one walking Journey. Otherwise (ok) the walk is always listed, ranked by score.
 *   noJourney: neither today nor the next Service Day gives a Journey and no walk applies; journeys is empty.
 *   noServiceNow: nothing runs now; journeys are the next Service Day's first (serviceDate moves), plus walking up to 120 min (#247).
 * @property {{ kind: 'noStopNear', name: string, metres: number } | { kind: 'regionalOnly' }} [reason]
 *   noJourney only, and only when known. noStopNear: an end has no stop within 5 km (name and metres of its nearest stop; checked first, Origin before Destination).
 *   regionalOnly: the nearest stop to an end is a Renfe station only regional trains serve (ADR-0022). Absent: show the bare message.
 * @property {Journey[]} journeys Up to 5 rides plus the walk, sorted by score (journeyScore.js), then arrival, fewer transfers, less walking.
 *   noServiceNow: the walk comes first, whatever its score.
 */

/** "Leave within N min": never negative. */
export const leaveWithin = (journey, nowMin) => Math.max(0, Math.round(journey.leaveMin - nowMin));

/** 'HH:MM' for service-day minutes (wraps past midnight). */
export const formatClock = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** The first Ride Leg of a Journey, or undefined for a walk-only Journey. */
export const firstRide = (journey) => journey.legs.find((l) => l.type === 'ride');

/** The Departure a Ride Leg plans to catch: atMin + line + headsign. */
export const plannedDeparture = (ride) => ride?.departures.find((d) => d.atMin === ride.departMin && d.line === ride.departLine && d.headsign === ride.departHeadsign);

/** True when the planned first departure comes from live Arrivals. */
export const isLive = (journey) => Boolean(plannedDeparture(firstRide(journey))?.live);

/** A walk that links two rides is a Transfer. */
export const isTransferWalk = (legs, i) => legs[i]?.type === 'walk' && legs[i - 1]?.type === 'ride' && legs[i + 1]?.type === 'ride';
