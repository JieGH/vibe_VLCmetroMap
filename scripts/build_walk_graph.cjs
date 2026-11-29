// Builds the on-device walk graph for Walk Legs (ADR-0014): walkable OSM ways (streets, footpaths,
// steps and tracks) within KEEP_M of any Station or EMT stop, contracted to junction-to-junction edges,
// stripped of isolated fragments and split into lazy tiles in src/data/walk-graph/.
//
// Tile file t<ix>_<iy>.json is a flat int array, one edge after another:
//   [n, x0, y0, dx1, dy1, ..., dx(n-1), dy(n-1), ...]
// x/y are lng/lat in 1e-5 degrees; the first point is absolute, the rest are deltas. An edge is
// stored in every tile its geometry touches. Nodes are identified by their coordinates.
//
// Usage: npm run build:walk-graph   (raw Overpass responses are cached in data/walk_graph_raw/)

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const rawDir = path.join(root, 'data/walk_graph_raw');
const outDir = path.join(root, 'src/data/walk-graph');
const FETCH_CELL = 0.05; // degrees per Overpass request
const TILE = 0.02; // degrees per output tile (the router reads the same constant from index.json)
const KEEP_M = 1200;
const SNAP_M = 150; // the router's snap distance (walkRoute.js)
const MIN_COMPONENT_EDGES = 100; // a smaller island is a dead end for a stop that snaps to it
const OVERPASS = 'https://overpass-api.de/api/interpreter';
// No cycleways: footpaths, steps and tracks let a walk cut through parks and stairs.
const HIGHWAY = 'living_street|pedestrian|residential|unclassified|tertiary|tertiary_link|secondary|secondary_link|primary|primary_link|service|footway|path|steps|track';
const isStreet = (el) => new RegExp(`^(${HIGHWAY})$`).test(el.tags?.highway ?? '') && el.tags.foot !== 'no' && el.tags.access !== 'private' && el.tags.area !== 'yes';

const [W, S, E, N] = JSON.parse(fs.readFileSync(path.join(root, 'src/data/map_region.json'))).bbox;

const stops = [
  ...JSON.parse(fs.readFileSync(path.join(root, 'src/data/emt_stops.json'))).map((s) => s.coordinates),
  ...JSON.parse(fs.readFileSync(path.join(root, 'src/data/gtfs_expanded.json'))).features
    .filter((f) => f.geometry.type === 'Point').map((f) => f.geometry.coordinates),
];

const KY = 110540;
const KX = 111320 * Math.cos(((S + N) / 2) * Math.PI / 180);
const metres = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);

// Stops bucketed by 0.01 degree cell for the keep test.
const B = 0.01;
const stopCells = new Map();
for (const s of stops) {
  const k = `${Math.floor(s[0] / B)},${Math.floor(s[1] / B)}`;
  if (!stopCells.has(k)) stopCells.set(k, []);
  stopCells.get(k).push(s);
}
const nearStop = (p) => {
  const cx = Math.floor(p[0] / B);
  const cy = Math.floor(p[1] / B);
  for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
    for (const s of stopCells.get(`${cx + i},${cy + j}`) ?? []) if (metres(p, s) <= KEEP_M) return true;
  }
  return false;
};

const query = (s, w, n, e) => `[out:json][timeout:300][bbox:${s},${w},${n},${e}];
(
  way["highway"~"^(${HIGHWAY})$"]["foot"!="no"]["access"!="private"]["area"!="yes"];
);
out geom;`;

const fetchCell = async (cx, cy) => {
  const file = path.join(rawDir, `${cx}_${cy}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file));
  const [w, s] = [W + cx * FETCH_CELL, S + cy * FETCH_CELL];
  const q = query(s, w, Math.min(s + FETCH_CELL, N), Math.min(w + FETCH_CELL, E));
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(OVERPASS, { method: 'POST', headers: { 'User-Agent': 'xarxa-walk-graph/1.0' }, body: new URLSearchParams({ data: q }) });
    if (res.ok) {
      const json = await res.json();
      fs.writeFileSync(file, JSON.stringify(json.elements));
      return json.elements;
    }
    if (attempt === 5) throw new Error(`Overpass HTTP ${res.status} for cell ${cx},${cy}`);
    await new Promise((r) => setTimeout(r, 15000 * attempt));
  }
};

const r5 = (v) => Math.round(v * 1e5);

(async () => {
  fs.mkdirSync(rawDir, { recursive: true });
  const ways = new Map();
  for (let cx = 0; W + cx * FETCH_CELL < E; cx += 1) {
    for (let cy = 0; S + cy * FETCH_CELL < N; cy += 1) {
      const lo = [W + cx * FETCH_CELL, S + cy * FETCH_CELL];
      const hasStop = stops.some((p) => p[0] > lo[0] - 0.02 && p[0] < lo[0] + FETCH_CELL + 0.02 && p[1] > lo[1] - 0.02 && p[1] < lo[1] + FETCH_CELL + 0.02);
      if (!hasStop) continue;
      for (const el of await fetchCell(cx, cy)) if (el.type === 'way' && el.geometry && isStreet(el)) ways.set(el.id, el);
      process.stdout.write('.');
    }
  }
  console.log(`\n${ways.size} ways`);

  // Per-way point lists in integer units, with the OSM node id for junction detection.
  const uses = new Map();
  const lines = [];
  for (const w of ways.values()) {
    const pts = w.geometry.map((g, i) => [r5(g.lon), r5(g.lat), w.nodes[i]]);
    lines.push(pts);
    pts.forEach(([, , id], i) => uses.set(id, (uses.get(id) ?? 0) + (i === 0 || i === pts.length - 1 ? 2 : 1)));
  }

  // Split ways at junctions (nodes used more than once), keep pieces near a stop.
  const key = (p) => `${p[0]},${p[1]}`;
  const edges = [];
  for (const pts of lines) {
    let cur = [pts[0]];
    for (let i = 1; i < pts.length; i += 1) {
      cur.push(pts[i]);
      if (uses.get(pts[i][2]) > 1 || i === pts.length - 1) {
        if (cur.some((p) => nearStop([p[0] / 1e5, p[1] / 1e5]))) edges.push(cur.map((p) => [p[0], p[1]]));
        cur = [pts[i]];
      }
    }
  }

  // Contract degree-2 nodes: merge the two edges meeting there (never a loop onto itself).
  const adj = new Map();
  const add = (k, e) => { if (!adj.has(k)) adj.set(k, new Set()); adj.get(k).add(e); };
  const live = new Set(edges);
  for (const e of edges) { add(key(e[0]), e); add(key(e[e.length - 1]), e); }
  for (const [k, set] of adj) {
    if (set.size !== 2) continue;
    const [a, b] = [...set];
    if (a === b) continue;
    const orient = (e, atEnd) => (key(e[e.length - 1]) === k) === atEnd ? e : [...e].reverse();
    const A = orient(a, true);
    const Bw = orient(b, false);
    const merged = [...A, ...Bw.slice(1)];
    live.delete(a); live.delete(b); live.add(merged);
    set.clear();
    for (const [other, ends] of [[key(merged[0]), merged], [key(merged[merged.length - 1]), merged]]) {
      const s = adj.get(other);
      s.delete(a); s.delete(b); s.add(ends);
    }
  }

  // Drop zero-length edges.
  const clean = [];
  for (const e of live) {
    const pts = e.filter((p, i) => i === 0 || p[0] !== e[i - 1][0] || p[1] !== e[i - 1][1]);
    if (pts.length >= 2) clean.push(pts);
  }

  // Connected components (nodes are coordinates, as in the router). A component under MIN_COMPONENT_EDGES is dropped,
  // unless it holds the only street within SNAP_M of some stop: that stop would lose its snap.
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  for (const pts of clean) for (const p of [pts[0], pts[pts.length - 1]]) if (!parent.has(key(p))) parent.set(key(p), key(p));
  for (const pts of clean) parent.set(find(key(pts[0])), find(key(pts[pts.length - 1])));
  const size = new Map();
  for (const pts of clean) { const r = find(key(pts[0])); size.set(r, (size.get(r) ?? 0) + 1); }

  // Segments in 0.002 degree cells (a cell is wider than SNAP_M), to find the nearest street of a stop.
  const SC = 0.002 * 1e5;
  const segCells = new Map();
  clean.forEach((pts, ei) => {
    for (let i = 1; i < pts.length; i += 1) {
      const [a, b] = [pts[i - 1], pts[i]];
      for (let x = Math.floor(Math.min(a[0], b[0]) / SC); x <= Math.floor(Math.max(a[0], b[0]) / SC); x += 1) {
        for (let y = Math.floor(Math.min(a[1], b[1]) / SC); y <= Math.floor(Math.max(a[1], b[1]) / SC); y += 1) {
          const c = `${x},${y}`;
          if (!segCells.has(c)) segCells.set(c, []);
          segCells.get(c).push([ei, i]);
        }
      }
    }
  });
  const segDist = (p, a, b) => {
    const dx = (b[0] - a[0]) * KX / 1e5;
    const dy = (b[1] - a[1]) * KY / 1e5;
    const len2 = dx * dx + dy * dy;
    const px = (p[0] * 1e5 - a[0]) * KX / 1e5;
    const py = (p[1] * 1e5 - a[1]) * KY / 1e5;
    const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
    return Math.hypot(px - t * dx, py - t * dy);
  };
  const dropped = (ei) => size.get(find(key(clean[ei][0]))) < MIN_COMPONENT_EDGES;
  const keepRoots = new Set();
  let lost = 0;
  for (const s of stops) {
    const cx = Math.floor((s[0] * 1e5) / SC);
    const cy = Math.floor((s[1] * 1e5) / SC);
    let any = null;
    let kept = Infinity;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      for (const [ei, k] of segCells.get(`${cx + i},${cy + j}`) ?? []) {
        const d = segDist(s, clean[ei][k - 1], clean[ei][k]);
        if (d <= SNAP_M && (!any || d < any.d)) any = { d, ei };
        if (!dropped(ei)) kept = Math.min(kept, d);
      }
    }
    if (any && kept > SNAP_M) { lost += 1; keepRoots.add(find(key(clean[any.ei][0]))); }
  }
  const pruned = clean.filter((pts, ei) => !dropped(ei) || keepRoots.has(find(key(pts[0]))));
  console.log(`${clean.length - pruned.length} of ${clean.length} edges pruned; ${lost} stops would lose their snap, ${keepRoots.size} small components kept for them`);

  // Tile.
  const tiles = new Map();
  let edgeCount = 0;
  for (const pts of pruned) {
    edgeCount += 1;
    const cells = new Set();
    pts.forEach((p, i) => {
      const q = i ? pts[i - 1] : p;
      for (let x = Math.floor(Math.min(p[0], q[0]) / (TILE * 1e5)); x <= Math.floor(Math.max(p[0], q[0]) / (TILE * 1e5)); x += 1) {
        for (let y = Math.floor(Math.min(p[1], q[1]) / (TILE * 1e5)); y <= Math.floor(Math.max(p[1], q[1]) / (TILE * 1e5)); y += 1) cells.add(`${x}_${y}`);
      }
    });
    const flat = [pts.length, pts[0][0], pts[0][1]];
    for (let i = 1; i < pts.length; i += 1) flat.push(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (const c of cells) { if (!tiles.has(c)) tiles.set(c, []); tiles.get(c).push(...flat); }
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  let total = 0;
  let largest = 0;
  for (const [c, flat] of tiles) {
    const body = JSON.stringify(flat);
    fs.writeFileSync(path.join(outDir, `t${c}.json`), body);
    total += body.length;
    largest = Math.max(largest, body.length);
  }
  console.log(`${edgeCount} edges, ${tiles.size} tiles, ${(total / 1e6).toFixed(2)} MB total, largest ${(largest / 1024).toFixed(1)} KB`);
})().catch((err) => { console.error(err); process.exit(1); });
