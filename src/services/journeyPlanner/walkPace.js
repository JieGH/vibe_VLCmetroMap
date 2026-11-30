// Walking pace and walk estimates for the Live Journey (#173, study §5). Pure: no clock, no storage.
import { getDistance } from '../../utils/geoUtils';
import { WALKING_SPEED_MPS } from '../../utils/walking';

/** Street distance estimate: the straight line x 1.3, where the walk graph gives no real distance. */
export const DETOUR = 1.3;
export const MIN_PACE_MPS = 0.8;
export const MAX_PACE_MPS = 2.0;
export const STEADY_WALK_MS = 30000;
/** Within this of a boarding stop (or the Destination) counts as there. */
export const NEAR_STOP_M = 40;
// Between two fixes, slower or faster than this is standing still or a GPS jump, not walking.
const STEP_MIN_MPS = 0.5;
const STEP_MAX_MPS = 3;

/**
 * Remaining walk from a point to a place: metres, minutes (rounded up) and the platform time added for Metro.
 * With the PLANNED walk Leg (never one already re-timed) its own detour carries over: the remaining metres equal the
 * planned ones at the start and 0 on arrival, and a short steep detour does not multiply when the user is far away.
 */
export const walkTo = (from, to, paceMps = WALKING_SPEED_MPS, platformMin = 0, planned = null) => {
  const s = getDistance(from, to);
  const s0 = planned?.plannedMetres != null ? getDistance(planned.from.coordinates, planned.to.coordinates) : 0;
  const m0 = planned?.plannedMetres;
  const metres = Math.round(s0 > 0 ? Math.min((s * m0) / s0, s * DETOUR + Math.max(0, m0 - s0 * DETOUR)) : s * DETOUR);
  return { metres, minutes: Math.ceil(metres / paceMps / 60) + platformMin, exactMin: metres / paceMps / 60 + platformMin, platformMin };
};

/** Walk minutes the UI shows: the exact estimate rounded, plus one. Without `exactMin` the planning minutes as they are. */
export const walkMinutesShown = (leg) => (leg.exactMin != null ? Math.round(leg.exactMin) + 1 : leg.minutes);

/**
 * The user's own pace from consecutive fixes: distance over time across the latest steady run of walking.
 * Until that run lasts 30 s, the default pace. Clamped to 0.8-2.0 m/s.
 * @param {{coordinates: [number, number], at: number}[]} fixes oldest first, `at` in ms
 */
export const measuredPace = (fixes) => {
  if (fixes.length < 2) return WALKING_SPEED_MPS;
  let metres = 0;
  let start = fixes.length - 1;
  for (; start > 0; start -= 1) {
    const seconds = (fixes[start].at - fixes[start - 1].at) / 1000;
    const step = getDistance(fixes[start - 1].coordinates, fixes[start].coordinates);
    if (seconds <= 0 || step / seconds < STEP_MIN_MPS || step / seconds > STEP_MAX_MPS) break;
    metres += step;
  }
  const ms = fixes[fixes.length - 1].at - fixes[start].at;
  if (ms < STEADY_WALK_MS) return WALKING_SPEED_MPS;
  return Math.min(MAX_PACE_MPS, Math.max(MIN_PACE_MPS, metres / (ms / 1000)));
};
