// How good a Journey is (#184): its arrival plus what Transfers, waiting and walking cost. Lower is better, in minutes.
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { isStationMode } from './legMode';

const PLATFORM_MIN = 2;
const TRANSFER_COST = 5;
const COMFORT_SLACK_MIN = 2; // above it the slack is waiting, below it the connection is tight
const WAIT_COST = 0.5;
const WALK_COST = 0.25;
const TIGHT_COST = 2;

/** Platform time to board a ride, or at a stop (null: no stop). A change without a Walk Leg takes just this; a Walk Leg carries it in its minutes. */
export const sameStopMin = (at) => (isStationMode(at?.mode) ? PLATFORM_MIN : 0);

/** Cost of walking, at the planning pace. */
export const walkCost = (metres) => (WALK_COST * metres) / WALKING_SPEED_MPS / 60;

/** Cost of a tight connection. A ramp, so fractional live times do not make it jump. */
export const tightCost = (slack) => TIGHT_COST * Math.min(1, Math.max(0, COMFORT_SLACK_MIN - slack));

const transferCost = (slack) => TRANSFER_COST
  + WAIT_COST * Math.max(0, slack - COMFORT_SLACK_MIN)
  + tightCost(slack);

/**
 * The same for a planned and a Live Journey. Walking counts as planned: GPS movement alone must not reorder Journeys.
 * @param {import('./journeyShape').Journey} journey
 */
export const journeyScore = ({ legs, arriveMin }) => {
  let score = arriveMin;
  let walkMetres = 0; // summed first: equal walks must give equal scores, whatever their split
  legs.forEach((leg, i) => {
    if (leg.type === 'walk') {
      walkMetres += leg.plannedMetres ?? leg.metres;
      return;
    }
    const walk = legs[i - 1]?.type === 'walk' ? legs[i - 1] : null;
    const prev = legs[walk ? i - 2 : i - 1];
    if (prev) score += transferCost(leg.departMin - prev.arriveMin - (walk ? walk.minutes : sameStopMin(leg)));
  });
  return score + walkCost(walkMetres);
};

/** Plan order: lowest score; ties go to the earlier arrival, fewer Transfers, less walking. */
export const compareJourneys = (a, b) => journeyScore(a) - journeyScore(b) || a.arriveMin - b.arriveMin || a.transfers - b.transfers || a.walkMetres - b.walkMetres;
