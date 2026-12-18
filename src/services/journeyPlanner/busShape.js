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
export const metreFrame = (lat) => ({ kx: 111320 * Math.cos((lat * Math.PI) / 180), ky: 110540 });

// Nearest point of segment `i` of `xy` to `p`: distance, along-shape position `pos` and the segment parameter `t`.
const segmentHit = (xy, cum, i, p) => {
  const [ax, ay] = xy[i];
  const dx = xy[i + 1][0] - ax;
  const dy = xy[i + 1][1] - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2)) : 0;
  return { dist: Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy)), pos: cum[i] + t * Math.sqrt(len2), i, t };
};

/**
 * Every pass of the shape within `maxOffM` of `p`: the local minima of the distance, nearest first, those closer than
 * `mergeM` along the shape to a nearer one dropped. A loop, or a street the line takes twice, passes a point twice.
 */
export const passes = (xy, cum, p, maxOffM, mergeM = 0) => {
  const hits = [];
  for (let i = 0; i < xy.length - 1; i += 1) hits.push(segmentHit(xy, cum, i, p));
  const minima = hits.filter((h, i) => h.dist <= maxOffM && (i === 0 || h.dist <= hits[i - 1].dist) && (i === hits.length - 1 || h.dist < hits[i + 1].dist));
  const kept = [];
  for (const h of minima.sort((x, y) => x.dist - y.dist)) if (kept.every((k) => Math.abs(k.pos - h.pos) > mergeM)) kept.push(h);
  return kept;
};

// The passes of each stop that run in travel order with the least distance from the stops, or null when there is no such
// order. Not "nearest at or after the last one": on a loop that can take a later pass and strand the stops after it.
const inOrder = (options) => {
  const best = []; // best[k][c]: { cost, from } for the c-th pass of stop k
  for (let k = 0; k < options.length; k += 1) {
    best.push(options[k].map((hit) => {
      if (k === 0) return { cost: hit.dist, from: -1 };
      let pick = -1;
      options[k - 1].forEach((prev, c) => { if (prev.pos <= hit.pos && (pick < 0 || best[k - 1][c].cost < best[k - 1][pick].cost)) pick = c; });
      return pick < 0 ? { cost: Infinity, from: -1 } : { cost: hit.dist + best[k - 1][pick].cost, from: pick };
    }));
  }
  let c = best.at(-1).reduce((m, x, i, all) => (x.cost < all[m].cost ? i : m), 0);
  if (!Number.isFinite(best.at(-1)[c]?.cost)) return null;
  const hits = [];
  for (let k = options.length - 1; k >= 0; k -= 1) { hits.unshift(options[k][c]); c = best[k][c].from; }
  return hits;
};

/** `coords` ([lng, lat]) in metres of `frame`, with the running length along them. */
export const toMetres = (coords, frame) => {
  const xy = coords.map(([lng, lat]) => [lng * frame.kx, lat * frame.ky]);
  const cum = [0];
  for (let i = 1; i < xy.length; i += 1) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  return { xy, cum };
};

/**
 * The first shape that passes every stop of `stopCoords` ([lng, lat]) in order, each within `maxOffM` (40 m): its
 * metre geometry and one projection hit per stop. null when none fits.
 */
export const fitShape = (shapes, stopCoords, maxOffM = MAX_OFF_SHAPE_M) => {
  if (!shapes?.length || !stopCoords || stopCoords.length < 2) return null;
  const frame = metreFrame(stopCoords[0][1]);
  const stops = stopCoords.map(([lng, lat]) => [lng * frame.kx, lat * frame.ky]);
  for (const shape of shapes) {
    const { xy, cum } = toMetres(shape, frame);
    const options = stops.map((stop) => passes(xy, cum, stop, maxOffM));
    if (options.some((o) => !o.length)) continue;
    const hits = inOrder(options);
    if (hits) return { shape, frame, xy, cum, hits };
  }
  return null;
};

// The point of a fitShape hit.
export const pointAt = (shape, { i, t }) => [
  shape[i][0] + t * (shape[i + 1][0] - shape[i][0]),
  shape[i][1] + t * (shape[i + 1][1] - shape[i][1]),
];

// The shape between two hits of fitShape.
export const cutShape = (shape, a, b) => [pointAt(shape, a), ...shape.slice(a.i + 1, b.i + 1), pointAt(shape, b)];

/**
 * The fitted shape from the first to the last stop as vertices with their fractional stop index ({ index, coord }), by
 * `stopIndexes` (the index of each hit's stop in the caller's own stop list; stops without coordinates leave gaps).
 * A vertex between two stops sits at the share of the metres between them.
 */
export const trackOf = ({ shape, cum, hits }, stopIndexes) => {
  const metres = ({ i, t }) => cum[i] + t * (cum[i + 1] - cum[i]);
  const along = hits.map(metres);
  const track = hits.slice(0, -1).flatMap((hit, k) => {
    const span = along[k + 1] - along[k];
    const share = (m) => (span > 0 ? (m - along[k]) / span : 0); // two stops on the same metre: no span to divide
    return [
      { index: stopIndexes[k], coord: pointAt(shape, hit) },
      ...shape.slice(hit.i + 1, hits[k + 1].i + 1).map((coord, j) => ({ index: stopIndexes[k] + share(cum[hit.i + 1 + j]) * (stopIndexes[k + 1] - stopIndexes[k]), coord })),
    ];
  });
  return track.concat({ index: stopIndexes.at(-1), coord: pointAt(shape, hits.at(-1)) });
};

/**
 * Sub-polyline of the line shape that fits `stopCoords` ([lng, lat], board to alight), running
 * from the board stop's projection to the alight stop's projection. null when no shape has
 * every stop within `maxOffM` (40 m) in travel order.
 */
export const sliceBusShape = (shapes, stopCoords, maxOffM = MAX_OFF_SHAPE_M) => {
  const fit = fitShape(shapes, stopCoords, maxOffM);
  return fit && cutShape(fit.shape, fit.hits[0], fit.hits.at(-1));
};
