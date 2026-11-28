// Street-following Walk Legs routed on the device (ADR-0014): A* over the OSM walk graph tiles in
// src/data/walk-graph (scripts/build_walk_graph.cjs). No network request at runtime.
// routeWalk returns null when an end cannot snap to a street or no route is found; the caller then
// keeps the straight dashed line.
import { getDistance } from '../../utils/geoUtils';

const TILE_DEG = 0.02;
const MARGIN_M = 300;
const SNAP_M = 150;
const MAX_EXPANDED = 20000;
const MEMO_MAX = 200;

const loaders = import.meta.glob('../../data/walk-graph/t*.json');
const tileCache = new Map();
const loadTile = (ix, iy) => {
  const load = loaders[`../../data/walk-graph/t${ix}_${iy}.json`];
  if (!load) return Promise.resolve([]);
  if (!tileCache.has(`${ix}_${iy}`)) tileCache.set(`${ix}_${iy}`, load().then((m) => decodeTile(m.default)));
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

const pathLength = (pts) => pts.slice(1).reduce((s, p, i) => s + getDistance(pts[i], p), 0);
const nodeKey = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;

// Nearest point of any edge: { edge, seg, t, point, dist } or null beyond SNAP_M.
const snap = (edges, p) => {
  const kx = Math.cos((p[1] * Math.PI) / 180);
  let best = null;
  edges.forEach((pts, edge) => {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [ax, ay] = pts[i];
      const dx = (pts[i + 1][0] - ax) * kx;
      const dy = pts[i + 1][1] - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, (((p[0] - ax) * kx) * dx + (p[1] - ay) * dy) / len2)) : 0;
      const point = [ax + (pts[i + 1][0] - ax) * t, ay + (pts[i + 1][1] - ay) * t];
      const dist = getDistance(p, point);
      if (!best || dist < best.dist) best = { edge, seg: i, point, dist };
    }
  });
  return best && best.dist <= SNAP_M ? best : null;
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

/**
 * A* over `edges` (arrays of [lng, lat] points, nodes are the edge ends) from `from` to `to`.
 * Exported for tests with synthetic graphs. Returns the [lng, lat] polyline or null.
 */
export const routeOnEdges = (edges, from, to, maxExpanded = MAX_EXPANDED) => {
  const a = snap(edges, from);
  const b = snap(edges, to);
  if (!a || !b) return null;

  const adj = new Map();
  const link = (k1, k2, pts) => {
    for (const [x, y, p] of [[k1, k2, pts], [k2, k1, [...pts].reverse()]]) {
      if (!adj.has(x)) adj.set(x, []);
      adj.get(x).push({ to: y, pts: p, len: pathLength(p) });
    }
  };
  const coords = new Map();
  const reg = (p) => { const k = nodeKey(p); coords.set(k, p); return k; };

  // Each snap splits its edge at the snapped point; two snaps on one edge also connect directly.
  const splits = new Map();
  for (const [name, s] of [['S', a], ['T', b]]) {
    if (!splits.has(s.edge)) splits.set(s.edge, []);
    splits.get(s.edge).push({ name, s });
  }
  edges.forEach((pts, i) => {
    const marks = (splits.get(i) ?? []).sort((m, n) => m.s.seg - n.s.seg || getDistance(pts[m.s.seg], m.s.point) - getDistance(pts[n.s.seg], n.s.point));
    let prevKey = reg(pts[0]);
    let prevPts = [pts[0]];
    let from0 = 0;
    for (const { name, s } of marks) {
      const nk = `@${name}`;
      coords.set(nk, s.point);
      link(prevKey, nk, [...prevPts, ...pts.slice(from0 + 1, s.seg + 1), s.point].filter((p, j, arr) => j === 0 || p !== arr[j - 1]));
      prevKey = nk;
      prevPts = [s.point];
      from0 = s.seg;
    }
    link(prevKey, reg(pts[pts.length - 1]), [...prevPts, ...pts.slice(from0 + 1)]);
  });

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
      for (let c = k; prev.has(c); c = prev.get(c).from) legs.push(prev.get(c).pts);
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
        prev.set(e.to, { from: k, pts: e.pts });
        open.push([cost + h(e.to), e.to]);
      }
    }
  }
  return null;
};

const memo = new Map();
const round = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

/**
 * Walking route along streets between two [lng, lat] points, or null (keep the straight line).
 * @returns {Promise<Array<[number, number]> | null>}
 */
export const routeWalk = async (from, to) => {
  const memoKey = `${round(from)}>${round(to)}`;
  if (memo.has(memoKey)) return memo.get(memoKey);
  const dLat = MARGIN_M / 110540;
  const dLng = MARGIN_M / (111320 * Math.cos((from[1] * Math.PI) / 180));
  const [x0, x1] = [Math.min(from[0], to[0]) - dLng, Math.max(from[0], to[0]) + dLng].map((v) => Math.floor(v / TILE_DEG));
  const [y0, y1] = [Math.min(from[1], to[1]) - dLat, Math.max(from[1], to[1]) + dLat].map((v) => Math.floor(v / TILE_DEG));
  const loads = [];
  for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) loads.push(loadTile(x, y));
  const seen = new Set();
  const edges = (await Promise.all(loads)).flat().filter((pts) => {
    const id = `${nodeKey(pts[0])}|${pts.length}|${nodeKey(pts[pts.length - 1])}`; // an edge sits in every tile it touches
    return !seen.has(id) && seen.add(id);
  });
  const result = routeOnEdges(edges, from, to);
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(memoKey, result);
  return result;
};
