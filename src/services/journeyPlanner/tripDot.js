// The blue GPS dot on the On trip stop list (#173): where the user is along a Ride Leg's stops. Pure.
import { getDistance } from '../../utils/geoUtils';

export const NEAR_BOARD_M = 150; // a Metro station is large
export const GOOD_ACCURACY_M = 65;
export const STALE_FIX_MS = 25000;
export const SLEEP_MIN = 1; // a tick this long after the one before: the app was asleep

/** When the app last woke from a sleep (a tick more than SLEEP_MIN after the one before), at `nowMin`; null when it never did. */
export const wokeAt = (trip, nowMin) => (trip.tick != null && nowMin - trip.tick > SLEEP_MIN ? nowMin : trip.woke ?? null);
// Renfe projects onto its shapes.json track when journeyOverlay has fitted one; the chords below are its fallback (C1 stays within 250 m of them, C6 does not).
const OFF_LINE_M = { metro: 150, bus: 250, metrobus: 250, renfe: 250 }; // bus chords between stops can sit off the curves; so can Renfe's, its stations are km apart

// Minutes after departure at each stop; evenly spaced when the Leg has no offsets.
const offsetsOf = (leg) => leg.stopOffsets ?? leg.stopIds.map((_, i) => (i * (leg.arriveMin - leg.departMin)) / Math.max(1, leg.stopIds.length - 1));

/** Index into leg.stopNames of the stop the vehicle is at, from the timetable offsets and the clock. */
export const currentStopIndex = (leg, nowMin) => {
  let at = 0;
  offsetsOf(leg).forEach((o, i) => { if (leg.departMin + o <= nowMin) at = i; });
  return at;
};

/** Minutes after departure at a fractional stop index: the inverse of timetableIndex. */
export const offsetAt = (leg, index) => {
  const offsets = offsetsOf(leg);
  const i = Math.min(offsets.length - 2, Math.max(0, Math.floor(index)));
  return offsets[i] + (offsets[i + 1] - offsets[i]) * (Math.min(offsets.length - 1, Math.max(0, index)) - i);
};

/** Fractional index into leg.stopIds from the timetable (same offsets and fallback as currentStopIndex), clamped to the list. */
export const timetableIndex = (leg, nowMin) => {
  const last = leg.stopIds.length - 1;
  const i = currentStopIndex(leg, nowMin);
  if (i >= last) return last;
  const offsets = offsetsOf(leg);
  const span = offsets[i + 1] - offsets[i];
  return span > 0 ? Math.min(last, i + Math.max(0, nowMin - leg.departMin - offsets[i]) / span) : i;
};

/** Nearest point of the line through the stops: candidate (distance in metres, fractional stop index) per segment. */
export const projections = (xy, p) => {
  const k = Math.cos((p[1] * Math.PI) / 180) * 111320; // metres per degree of longitude; latitude is 110574
  const m = (c) => [(c[0] - p[0]) * k, (c[1] - p[1]) * 110574];
  // a Renfe leg carries its shapes.json track (journeyOverlay.legStopXY): vertices with their fractional stop index; else the stop-to-stop chords
  const known = (xy.track ?? xy.map((coord, index) => (coord ? { index, coord } : null)).filter(Boolean)).map(({ index, coord }) => ({ i: index, v: m(coord) }));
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
 * Fractional stop index of a point on the line, or null when it is off the line. Of the segments within tolerance the one nearest `anchor`, so a loop does
 * not jump to a parallel part. With `within` (stops, may be Infinity): only segments that close to `anchor`, and of those the nearest to the point (a segment
 * next to the one the point is on would otherwise win by its clamped end).
 */
export const lineIndex = (xy, p, mode, anchor, within = null) => {
  const near = projections(xy, p).filter((c) => c.dist <= (OFF_LINE_M[mode] ?? OFF_LINE_M.metro) && Math.abs(c.index - anchor) <= (within ?? Infinity));
  const better = within == null ? (a, b) => Math.abs(b.index - anchor) < Math.abs(a.index - anchor) : (a, b) => b.dist < a.dist;
  return near.length ? near.reduce((a, b) => (better(a, b) ? b : a)).index : null;
};

/** A fix to trust: real (not the plan origin), fresh and accurate. The dot and the trip steps share this. */
export const isGoodFix = ({ fixAtMs = null, accuracy = null }, wallMs) => fixAtMs != null && wallMs - fixAtMs <= STALE_FIX_MS && (accuracy == null || accuracy <= GOOD_ACCURACY_M);

/**
 * Where the GPS dot sits on a Ride Leg's stop list, as a fractional index into leg.stopNames, and whether it is weak
 * (it breathes: its place then comes from the timetable). null: no dot.
 * @param {object} leg Ride Leg
 * @param {{kind: 'board'|'ride', nowMin: number, wallMs: number, position: [number, number]|null, accuracy?: number|null, fixAtMs?: number|null, stopXY: Array<[number, number]|null>}} ctx
 *   fixAtMs null: no fix yet (position may be the plan origin). stopXY: leg stop coordinates aligned with stopIds.
 * @returns {{index: number, weak: boolean}|null}
 */
export const tripDot = (leg, { kind, nowMin, wallMs, position, accuracy = null, fixAtMs = null, stopXY }) => {
  const weak = !isGoodFix({ fixAtMs, accuracy }, wallMs);
  if (kind === 'board') return position && leg.from.coordinates && getDistance(position, leg.from.coordinates) <= NEAR_BOARD_M ? { index: 0, weak } : null;
  const t = timetableIndex(leg, nowMin);
  if (weak || !position) return { index: t, weak: true };
  const i = lineIndex(stopXY, position, leg.mode, t); // nearest the timetable
  return i == null ? { index: t, weak: true } : { index: Math.min(leg.stopIds.length - 1, Math.max(0, i)), weak: false };
};
