// Walk Legs routed on the device (ADR-0014): A* over the OSM walk graph tiles (streets, footpaths, steps)
// in src/data/walk-graph (scripts/build_walk_graph.cjs). No network request at runtime.
// routeWalk returns null when an end cannot snap to the graph, no route is found or the route is a big
// detour (walkRouteOk); the caller then keeps the straight dashed line and straight x DETOUR minutes.
// walkLengths gives the planner the same distances to many stops at once, so line and minutes agree.
import { getDistance } from '../../utils/geoUtils';

const TILE_DEG = 0.02;
const MARGIN_M = 300;
const SNAP_M = 150;
const MAX_EXPANDED = 20000;
const MEMO_MAX = 200;
const WALK_MAX_RATIO = 2;
const WALK_MAX_EXTRA_M = 400;

/** A route is a detour worth hiding only when it is both over 2x the straight line and over 400 m longer than it. */
export const walkRouteOk = (pathM, straightM) => !(pathM > WALK_MAX_RATIO * straightM && pathM - straightM > WALK_MAX_EXTRA_M);

const loaders = import.meta.glob('../../data/walk-graph/t*.json');
const tileCache = new Map();
const loadTile = (ix, iy) => {
  const load = loaders[`../../data/walk-graph/t${ix}_${iy}.json`];
  if (!load) return Promise.resolve([]);
  if (!tileCache.has(`${ix}_${iy}`)) tileCache.set(`${ix}_${iy}`, load().then((m) => decodeTile(m.default), (err) => { tileCache.delete(`${ix}_${iy}`); throw err; })); // a failed tile is tried again by the next plan
  return tileCache.get(`${ix}_${iy}`);
};

// Flat [n, x0, y0, dx, dy, ...] (1e-5 degrees) to edges of [lng, lat] points.
const decodeTile = (flat) => {
  const edges = [];
  for (let i = 0; i < flat.length;) {
    const n = flat[i];
    let x = flat[i + 1];
    let y = flat[i + 2];
    const pts = [[x / 1e5, y / 1e5]];
    for (let k = 1; k < n; k += 1) {
      x += flat[i + 1 + 2 * k];
      y += flat[i + 2 + 2 * k];
      pts.push([x / 1e5, y / 1e5]);
    }
    edges.push(pts);
    i += 1 + 2 * n;
  }
  return edges;
};

export const pathLength = (pts) => pts.slice(1).reduce((s, p, i) => s + getDistance(pts[i], p), 0);
const nodeKey = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;

// Per-edge facts, computed once and kept on the edge array (a WeakMap lookup per edge per snap is too slow): the
// tiles' edges are long-lived and every plan reads thousands of them.
const factsOf = (pts) => {
  if (!pts.facts) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    pts.facts = { ends: [nodeKey(pts[0]), nodeKey(pts[pts.length - 1])], len: pathLength(pts), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  }
  return pts.facts;
};

// Edges bucketed by 0.002 degree cell (wider than SNAP_M), built once per tile range: a snap reads the 3x3 cells around it.
const CELL_DEG = 0.002;
const grids = new WeakMap();
const nearEdges = (edges, p) => {
  if (!grids.has(edges)) {
    const grid = new Map();
    edges.forEach((pts, i) => {
      const [x0, y0, x1, y1] = factsOf(pts).box;
      for (let x = Math.floor(x0 / CELL_DEG); x <= Math.floor(x1 / CELL_DEG); x += 1) {
        for (let y = Math.floor(y0 / CELL_DEG); y <= Math.floor(y1 / CELL_DEG); y += 1) {
          const k = `${x},${y}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(i);
        }
      }
    });
    grids.set(edges, grid);
  }
  const grid = grids.get(edges);
  const [cx, cy] = [Math.floor(p[0] / CELL_DEG), Math.floor(p[1] / CELL_DEG)];
  const ids = new Set();
  for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (const i of grid.get(`${cx + dx},${cy + dy}`) ?? []) ids.add(i);
  return [...ids].sort((m, n) => m - n); // edge order, so ties resolve as a full scan would
};

// Nearest point of any edge: { edge, seg, t, point, dist } or null beyond SNAP_M.
const snap = (edges, p) => {
  const kx = Math.cos((p[1] * Math.PI) / 180);
  let best = null;
  let bestD2 = (SNAP_M / 110540) ** 2 * 1.2; // beyond SNAP_M is no snap: lets the box test skip far edges
  for (const edge of nearEdges(edges, p)) {
    const pts = edges[edge];
    const [x0, y0, x1, y1] = factsOf(pts).box;
    const bx = Math.max(x0 - p[0], 0, p[0] - x1) * kx;
    const by = Math.max(y0 - p[1], 0, p[1] - y1);
    if (bx * bx + by * by > bestD2) continue;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [ax, ay] = pts[i];
      const dx = (pts[i + 1][0] - ax) * kx;
      const dy = pts[i + 1][1] - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, (((p[0] - ax) * kx) * dx + (p[1] - ay) * dy) / len2)) : 0;
      const point = [ax + (pts[i + 1][0] - ax) * t, ay + (pts[i + 1][1] - ay) * t];
      const ex = (p[0] - point[0]) * kx;
      const ey = p[1] - point[1];
      const d2 = ex * ex + ey * ey; // planar, only to rank segments: haversine on every segment is too slow for many stops
      if (d2 < bestD2) { bestD2 = d2; best = { edge, seg: i, point }; }
    }
  }
  if (!best) return null;
  best.dist = getDistance(p, best.point);
  return best.dist <= SNAP_M ? best : null;
};

class Heap {
  constructor() { this.a = []; }
  push(item) {
    const a = this.a;
    a.push(item);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c][0] < a[m][0]) m = c;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

/** Adjacency of the edges, each snap in `marks` ([['S', snap], ...]) splitting its edge at the snapped point. */
const buildAdj = (edges, marks) => {
  const adj = new Map();
  const link = (k1, k2, pts, len) => {
    for (const [x, y, rev] of [[k1, k2, false], [k2, k1, true]]) {
      if (!adj.has(x)) adj.set(x, []);
      adj.get(x).push({ to: y, pts, rev, len });
    }
  };
  const coords = new Map();

  // Two snaps on one edge also connect directly.
  const splits = new Map();
  for (const [name, s] of marks) {
    if (!splits.has(s.edge)) splits.set(s.edge, []);
    splits.get(s.edge).push({ name, s });
  }
  edges.forEach((pts, i) => {
    const { ends, len } = factsOf(pts);
    coords.set(ends[0], pts[0]);
    coords.set(ends[1], pts[pts.length - 1]);
    if (!splits.has(i)) { link(ends[0], ends[1], pts, len); return; }
    const sorted = splits.get(i).sort((m, n) => m.s.seg - n.s.seg || getDistance(pts[m.s.seg], m.s.point) - getDistance(pts[n.s.seg], n.s.point));
    let prevKey = ends[0];
    let prevPts = [pts[0]];
    let from0 = 0;
    for (const { name, s } of sorted) {
      const nk = `@${name}`;
      coords.set(nk, s.point);
      const piece = [...prevPts, ...pts.slice(from0 + 1, s.seg + 1), s.point].filter((p, j, arr) => j === 0 || p !== arr[j - 1]);
      link(prevKey, nk, piece, pathLength(piece));
      prevKey = nk;
      prevPts = [s.point];
      from0 = s.seg;
    }
    const rest = [...prevPts, ...pts.slice(from0 + 1)];
    link(prevKey, ends[1], rest, pathLength(rest));
  });
  return { adj, coords };
};

/**
 * A* over `edges` (arrays of [lng, lat] points, nodes are the edge ends) from `from` to `to`.
 * Exported for tests with synthetic graphs. Returns the [lng, lat] polyline or null.
 */
export const routeOnEdges = (edges, from, to, maxExpanded = MAX_EXPANDED) => {
  const a = snap(edges, from);
  const b = snap(edges, to);
  if (!a || !b) return null;
  const { adj, coords } = buildAdj(edges, [['S', a], ['T', b]]);

  const goal = coords.get('@T');
  const h = (k) => getDistance(coords.get(k), goal);
  const g = new Map([['@S', 0]]);
  const prev = new Map();
  const open = new Heap();
  open.push([h('@S'), '@S']);
  const done = new Set();
  let expanded = 0;
  while (open.size) {
    const [, k] = open.pop();
    if (done.has(k)) continue;
    if (k === '@T') {
      const legs = [];
      for (let c = k; prev.has(c); c = prev.get(c).from) { const { e } = prev.get(c); legs.push(e.rev ? [...e.pts].reverse() : e.pts); }
      const out = [from, ...legs.reverse().flat(), to];
      return out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0] || p[1] !== out[i - 1][1]);
    }
    done.add(k);
    expanded += 1;
    if (expanded > maxExpanded) return null;
    for (const e of adj.get(k) ?? []) {
      const cost = g.get(k) + e.len;
      if (cost < (g.get(e.to) ?? Infinity)) {
        g.set(e.to, cost);
        prev.set(e.to, { from: k, e });
        open.push([cost + h(e.to), e.to]);
      }
    }
  }
  return null;
};

const memo = new Map();
const round = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

const ranges = new Map(); // tile range -> deduped edges, so the origin's and destination's tiles are not merged again on every plan
const RANGES_MAX = 8;

/** The edges of every tile within `marginM` of the points. `oneByOne`: the tiles are asked for one after the other (the background load, so it does not take the line from the map). */
const loadEdges = async (points, marginM, oneByOne = false) => {
  const dLat = marginM / 110540;
  const dLng = marginM / (111320 * Math.cos((points[0][1] * Math.PI) / 180));
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs) - dLng, Math.max(...xs) + dLng].map((v) => Math.floor(v / TILE_DEG));
  const [y0, y1] = [Math.min(...ys) - dLat, Math.max(...ys) + dLat].map((v) => Math.floor(v / TILE_DEG));
  const key = `${x0},${x1},${y0},${y1}`;
  if (!ranges.has(key)) {
    const loads = [];
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) loads.push(oneByOne ? [x, y] : loadTile(x, y));
    if (oneByOne) for (let i = 0; i < loads.length; i += 1) loads[i] = await loadTile(...loads[i]);
    const seen = new Set();
    const edges = (await Promise.all(loads)).flat().filter((pts) => {
      const { ends } = factsOf(pts);
      const id = `${ends[0]}|${nodeKey(pts[1])}|${pts.length}|${ends[1]}`; // an edge sits in every tile it touches
      return !seen.has(id) && seen.add(id);
    });
    if (ranges.size >= RANGES_MAX) ranges.delete(ranges.keys().next().value);
    ranges.set(key, edges);
  }
  return ranges.get(key);
};

/**
 * Walking route along the graph between two [lng, lat] points, or null (keep the straight line).
 * @returns {Promise<Array<[number, number]> | null>}
 */
export const routeWalk = async (from, to) => {
  const memoKey = `${round(from)}>${round(to)}`;
  if (memo.has(memoKey)) return memo.get(memoKey);
  const route = routeOnEdges(await loadEdges([from, to], MARGIN_M), from, to);
  const result = route && walkRouteOk(pathLength(route), getDistance(from, to)) ? route : null;
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(memoKey, result);
  return result;
};

const adjacency = new WeakMap(); // edges -> { nodeKey: [{ to, len }] }, built once per tile range
const adjOf = (edges) => {
  if (!adjacency.has(edges)) {
    const adj = new Map();
    const add = (x, y, len) => { if (!adj.has(x)) adj.set(x, []); adj.get(x).push({ to: y, len }); };
    for (const pts of edges) { const { ends, len } = factsOf(pts); add(ends[0], ends[1], len); add(ends[1], ends[0], len); }
    adjacency.set(edges, adj);
  }
  return adjacency.get(edges);
};

/**
 * Walking metres from `center` to each of `points` (null: not reachable within `maxPath`, no street within SNAP_M,
 * or a route walkRouteOk rejects), by one bounded Dijkstra. Same snapping and edges as routeWalk, so the metres are
 * the length of the line it would draw.
 * @returns {Array<number | null>}
 */
export const lengthsOnEdges = (edges, center, points, maxPath) => {
  const a = snap(edges, center);
  if (!a) return points.map(() => null);
  const adj = adjOf(edges);
  const along = (s) => pathLength(edges[s.edge].slice(0, s.seg + 1)) + getDistance(edges[s.edge][s.seg], s.point);
  // The snap is a virtual start joined to both ends of its edge (the edge itself stays usable).
  const { ends, len } = factsOf(edges[a.edge]);
  const at0 = along(a);
  const g = new Map([[ends[0], at0], [ends[1], len - at0]]);
  const open = new Heap();
  open.push([g.get(ends[0]), ends[0]]);
  open.push([g.get(ends[1]), ends[1]]);
  const done = new Set();
  while (open.size) {
    const [d, k] = open.pop();
    if (done.has(k)) continue;
    if (d > maxPath) break;
    done.add(k);
    for (const e of adj.get(k) ?? []) {
      if (d + e.len < (g.get(e.to) ?? Infinity)) {
        g.set(e.to, d + e.len);
        open.push([d + e.len, e.to]);
      }
    }
  }
  return points.map((p) => {
    const t = snap(edges, p);
    if (!t) return null;
    const pts = edges[t.edge];
    const { ends: te, len: tl } = factsOf(pts);
    const at = along(t);
    let path = Math.min((g.get(te[0]) ?? Infinity) + at, (g.get(te[1]) ?? Infinity) + tl - at);
    if (t.edge === a.edge) path = Math.min(path, Math.abs(at0 - at));
    const metres = a.dist + path + t.dist;
    return path <= maxPath && walkRouteOk(metres, getDistance(center, p)) ? Math.round(metres) : null;
  });
};

/** lengthsOnEdges over the tiles around `center`. */
export const walkLengths = async (center, points, maxPath) => lengthsOnEdges(await loadEdges([center], maxPath), center, points, maxPath);

/** Load the tiles a plan from or to `center` reads (the same range walkLengths asks for), so the plan finds them. */
export const warmWalk = (center, maxPath) => loadEdges([center], maxPath, true);
