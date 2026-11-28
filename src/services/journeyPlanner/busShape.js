// Street-following EMT bus polylines (#180): pick the GTFS shape that fits a Ride Leg's
// stops and cut it between the board and alight stops. Pure; the caller falls back to
// stop-to-stop lines when this returns null.

const MAX_OFF_SHAPE_M = 40;
const loaders = import.meta.glob('../../data/emt-shapes/L*.json');

/** Lazy-loads a line's shapes (array of [lng, lat] polylines), or null for an unknown line. */
export const loadBusShapes = async (line) => {
  const load = loaders[`../../data/emt-shapes/L${line}.json`];
  return load ? (await load()).default.shapes : null;
};

// Local metre frame (equirectangular) around a reference latitude.
const frame = (lat) => ({ kx: 111320 * Math.cos((lat * Math.PI) / 180), ky: 110540 });

// Projection of stop `p` onto the nearest point of `xy` at or after along-shape position `from`.
const project = (xy, cum, p, from) => {
  let best = null;
  for (let i = 0; i < xy.length - 1; i += 1) {
    const [ax, ay] = xy[i];
    const dx = xy[i + 1][0] - ax;
    const dy = xy[i + 1][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2)) : 0;
    const pos = cum[i] + t * Math.sqrt(len2);
    if (pos < from) continue;
    const dist = Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy));
    if (!best || dist < best.dist) best = { dist, pos, i, t };
  }
  return best;
};

/**
 * Sub-polyline of the line shape that fits `stopCoords` ([lng, lat], board to alight), running
 * from the board stop's projection to the alight stop's projection. null when no shape has
 * every stop within `maxOffM` (40 m) in travel order.
 */
export const sliceBusShape = (shapes, stopCoords, maxOffM = MAX_OFF_SHAPE_M) => {
  if (!shapes?.length || !stopCoords || stopCoords.length < 2) return null;
  const { kx, ky } = frame(stopCoords[0][1]);
  const toXy = ([lng, lat]) => [lng * kx, lat * ky];
  const stops = stopCoords.map(toXy);
  for (const shape of shapes) {
    const xy = shape.map(toXy);
    const cum = [0];
    for (let i = 1; i < xy.length; i += 1) {
      cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    }
    let from = 0;
    const hits = [];
    for (const s of stops) {
      const hit = project(xy, cum, s, from);
      if (!hit || hit.dist > maxOffM) break;
      hits.push(hit);
      from = hit.pos;
    }
    if (hits.length !== stops.length) continue;
    const at = ({ i, t }) => [
      shape[i][0] + t * (shape[i + 1][0] - shape[i][0]),
      shape[i][1] + t * (shape[i + 1][1] - shape[i][1]),
    ];
    const a = hits[0];
    const b = hits[hits.length - 1];
    return [at(a), ...shape.slice(a.i + 1, b.i + 1), at(b)];
  }
  return null;
};
