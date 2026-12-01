// Test support (not app code): the app's loop for one trip on a bus Ride Leg, as useLiveJourney feeds it: liveJourney, advanceTrip, busMarkerTarget.
// `toMin(wallMs)` and `toWall(min)` map wall ms to service-day minutes and back. Used by boardHold.test.js and liveTracking.replay.test.js.
import { liveJourney, arrivalsKey, holdOf } from './liveJourney';
import { advanceTrip, stepsOf, tripOf, INITIAL_TRIP } from './tripProgress';
import { plannedDeparture } from './journeyShape';
import { busMarkerTarget } from './busMarkerTarget';

/**
 * @param {object} journey a Journey whose Leg `legIndex` is the bus Ride
 * @param {{toMin: Function, toWall: Function, legIndex?: number, view?: 'trip'|'detail', state?: object}} o
 * @returns {{tick: (wallMs: number, o?: {rows?: object[], fix?: {p: number[], accuracy?: number, at?: number}}) => object}} `tick` returns the world:
 *   { s: trip state, live, leg, step, card (plannedDeparture), marker, departMin }
 */
export const makeTripWorld = (journey, { toMin, toWall, legIndex = 1, view = 'trip', state = { ...INITIAL_TRIP, cur: legIndex }, chosen, markerFn = busMarkerTarget }) => {
  const w = { s: state, arrivals: {}, fix: null, prev: null };
  w.tick = (wallMs, { rows, fix } = {}) => {
    if (rows) w.arrivals = { [arrivalsKey(journey.legs[legIndex])]: rows };
    if (fix) w.fix = { position: fix.p, accuracy: fix.accuracy ?? 5, fixAtMs: fix.at ?? wallMs };
    const nowMin = toMin(wallMs);
    let live;
    for (let n = 0; n < 6; n += 1) {
      live = liveJourney(journey, { nowMin, origin: w.fix && { coordinates: w.fix.position }, arrivals: w.arrivals, chosen, locked: view === 'trip' ? w.s.held ?? undefined : undefined, trip: view === 'trip' ? tripOf(w.s, journey) : undefined, previewHold: view === 'detail' ? w.hold : undefined });
      if (view !== 'trip') { w.hold = holdOf(live.legs[legIndex]) ?? undefined; break; } // the hook's preview hold: what the card showed last
      const next = advanceTrip(w.s, live, { nowMin, wallMs, fix: w.fix });
      if (next === w.s) break;
      w.s = next;
    }
    const step = view === 'trip' ? stepsOf(journey)[w.s.cur] : null;
    const leg = live.legs[legIndex];
    const marker = markerFn({ live, planned: journey, view, step, nowMs: wallMs, toWall, choiceKey: null, prev: w.prev });
    w.prev = marker ?? w.prev;
    return Object.assign(w, { live, leg, step, card: plannedDeparture(leg), marker, departMin: leg.departMin });
  };
  return w;
};
