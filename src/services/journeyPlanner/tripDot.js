// The blue GPS dot on the On trip stop list (#173): where the user is along a Ride Leg's stops. Pure.
import { getDistance } from '../../utils/geoUtils';
import { currentStopIndex } from './tripProgress';

export const NEAR_BOARD_M = 150; // a Metro station is large
export const GOOD_ACCURACY_M = 65;
export const STALE_FIX_MS = 25000;
const OFF_LINE_M = { metro: 150, bus: 250 }; // bus chords between stops can sit off the curves

/** Fractional index into leg.stopIds from the timetable (same offsets and fallback as currentStopIndex), clamped to the list. */
export const timetableIndex = (leg, nowMin) => {
  const last = leg.stopIds.length - 1;
  const i = currentStopIndex(leg, nowMin);
  if (i >= last) return last;
  const offsets = leg.stopOffsets ?? leg.stopIds.map((_, k) => (k * (leg.arriveMin - leg.departMin)) / Math.max(1, last));
  const span = offsets[i + 1] - offsets[i];
  return span > 0 ? Math.min(last, i + Math.max(0, nowMin - leg.departMin - offsets[i]) / span) : i;
};

/** Nearest point of the line through the stops: candidate (distance in metres, fractional stop index) per segment. */
const projections = (xy, p) => {
  const k = Math.cos((p[1] * Math.PI) / 180) * 111320; // metres per degree of longitude; latitude is 110574
  const m = (c) => [(c[0] - p[0]) * k, (c[1] - p[1]) * 110574];
  const known = xy.map((c, i) => (c ? { i, v: m(c) } : null)).filter(Boolean);
  return known.slice(1).map((b, n) => {
    const a = known[n];
    const dx = b.v[0] - a.v[0];
    const dy = b.v[1] - a.v[1];
    const len2 = dx * dx + dy * dy;
    const u = len2 ? Math.min(1, Math.max(0, (-a.v[0] * dx - a.v[1] * dy) / len2)) : 0;
    return { dist: Math.hypot(a.v[0] + u * dx, a.v[1] + u * dy), index: a.i + u * (b.i - a.i) };
  });
};

/**
 * Where the GPS dot sits on a Ride Leg's stop list, as a fractional index into leg.stopNames, and whether it is weak
 * (it breathes: its place then comes from the timetable). null: no dot.
 * @param {object} leg Ride Leg
 * @param {{kind: 'board'|'ride', nowMin: number, wallMs: number, position: [number, number]|null, accuracy?: number|null, fixAtMs?: number|null, stopXY: Array<[number, number]|null>}} ctx
 *   fixAtMs null: no fix yet (position may be the plan origin). stopXY: leg stop coordinates aligned with stopIds.
 * @returns {{index: number, weak: boolean}|null}
 */
export const tripDot = (leg, { kind, nowMin, wallMs, position, accuracy = null, fixAtMs = null, stopXY }) => {
  const weak = fixAtMs == null || wallMs - fixAtMs > STALE_FIX_MS || (accuracy != null && accuracy > GOOD_ACCURACY_M);
  if (kind === 'board') return position && getDistance(position, leg.from.coordinates) <= NEAR_BOARD_M ? { index: 0, weak } : null;
  const t = timetableIndex(leg, nowMin);
  if (weak || !position) return { index: t, weak: true };
  // Of the segments within tolerance take the one nearest the timetable, so a loop does not jump to a parallel part.
  const near = projections(stopXY, position).filter((c) => c.dist <= (OFF_LINE_M[leg.mode] ?? OFF_LINE_M.metro));
  if (!near.length) return { index: t, weak: true };
  const best = near.reduce((a, b) => (Math.abs(b.index - t) < Math.abs(a.index - t) ? b : a));
  return { index: Math.min(leg.stopIds.length - 1, Math.max(0, best.index)), weak: false };
};
