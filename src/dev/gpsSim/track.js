// GPS emulator core (DEV and tests only). Turns a planned Journey into a track: positionAt(serviceMin).
// Pure: no clock, no Math.random. Used by the headless suite and by the browser emulator (browser.js).
import { getDistance } from '../../utils/geoUtils';
import { WALKING_SPEED_MPS } from '../../utils/walking';

const M_PER_DEG = 111195;

/** A [lng, lat] moved dxM metres east and dyM metres north. */
export const moveBy = ([lng, lat], dxM, dyM) => [lng + dxM / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)), lat + dyM / M_PER_DEG];

const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

// mulberry32-style hash of an integer: the same input always gives the same number in [0, 1).
const hash = (n) => {
  let t = (n + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** (mode, stopId) -> [lng, lat] from the planner's network (getNetwork()), for the stops between a ride's ends. */
export const stopLookup = (net) => {
  const byKey = new Map(net.stops.map((s) => [s.key, s.coordinates]));
  return (mode, id) => byKey.get(`${mode}:${id}`) ?? null;
};

/**
 * @param {import('../../services/journeyPlanner/journeyShape').Journey} journey
 * @param {object} [opts]
 * @param {number} [opts.paceMps] Walking speed along the straight line, default 1.25.
 * @param {number} [opts.startMin] When the user sets off, default journey.leaveMin.
 * @param {number} [opts.startDelayMin] Leaves this much later.
 * @param {number} [opts.jitterM] Seeded noise radius in metres.
 * @param {number} [opts.seed]
 * @param {[number, number][]} [opts.gapMin] [fromMin, toMin) windows with no fix.
 * @param {number} [opts.accuracyM] Reported accuracy, default 5.
 * @param {number} [opts.wrongWayMin] Walks away from the first stop for this long before turning round.
 * @param {number} [opts.boardMin] Departure the user boards on the first Ride Leg; default the planned one, or the next after arriving late.
 * @param {(mode: string, id: string) => [number, number]|null} [opts.stopCoords] See stopLookup.
 * @returns {((min: number) => {coordinates: [number, number], accuracy: number}|null) & {startMin: number, endMin: number}}
 */
export const trackFromJourney = (journey, opts = {}) => {
  const { paceMps = WALKING_SPEED_MPS, startDelayMin = 0, jitterM = 0, seed = 1, gapMin = [], accuracyM = 5, wrongWayMin = 0, stopCoords } = opts;
  const segs = [];
  let t = (opts.startMin ?? journey.leaveMin) + startDelayMin;
  let at = journey.legs[0].from.coordinates;
  const go = (to, until) => { segs.push({ t0: t, t1: until, a: at, b: to }); t = until; at = to; };
  const walkTo = (to) => go(to, t + getDistance(at, to) / paceMps / 60);

  if (wrongWayMin) {
    const to = journey.legs[0].to.coordinates;
    const d = getDistance(at, to) || 1;
    const away = (paceMps * 60 * wrongWayMin) / d; // walk the same line backwards
    const ux = ((to[0] - at[0]) * M_PER_DEG * Math.cos((at[1] * Math.PI) / 180));
    const uy = (to[1] - at[1]) * M_PER_DEG;
    go(moveBy(at, -ux * away, -uy * away), t + wrongWayMin);
  }

  const firstRide = journey.legs.findIndex((l) => l.type === 'ride');
  journey.legs.forEach((leg, i) => {
    if (leg.type === 'walk') {
      walkTo(leg.to.coordinates);
      go(at, t + (leg.platformMin ?? 0)); // from the station entrance to the platform
      return;
    }
    const times = [leg.departMin, ...leg.departures.map((d) => d.atMin)];
    let board = t <= leg.departMin ? leg.departMin : (times.filter((m) => m >= t).sort((a, b) => a - b)[0] ?? Math.ceil(t));
    if (i === firstRide && opts.boardMin != null) board = opts.boardMin;
    go(at, Math.max(t, board)); // wait at the boarding stop
    at = leg.from.coordinates;
    const last = leg.stopIds.length - 1;
    for (let k = 1; k <= last; k += 1) {
      const offset = leg.stopOffsets?.[k] ?? (k * (leg.arriveMin - leg.departMin)) / Math.max(1, last);
      const to = k === last ? leg.to.coordinates : (stopCoords?.(leg.mode, leg.stopIds[k]) ?? lerp(leg.from.coordinates, leg.to.coordinates, k / last));
      go(to, board + offset);
    }
  });

  const positionAt = (min) => {
    if (gapMin.some(([a, b]) => min >= a && min < b)) return null;
    const s = segs.find((x) => min < x.t1);
    let p = segs.at(-1).b;
    if (s) p = min <= s.t0 ? s.a : lerp(s.a, s.b, (min - s.t0) / (s.t1 - s.t0));
    if (jitterM) {
      const k = Math.round(min * 60) + seed * 7919;
      const angle = 2 * Math.PI * hash(k);
      const r = jitterM * hash(k + 1);
      p = moveBy(p, r * Math.cos(angle), r * Math.sin(angle));
    }
    return { coordinates: p, accuracy: accuracyM };
  };
  return Object.assign(positionAt, { startMin: segs[0].t0, endMin: t });
};
