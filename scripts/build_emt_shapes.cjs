// Builds street-following EMT bus polylines (#180) from the newest EMT GTFS feed.
//
// Output: src/data/emt-shapes/L<line>.json  { line, shapes: [[[lng, lat], ...], ...] }
// Lines are grouped by route_short_name. Each shape is simplified with Douglas-Peucker
// (TOLERANCE_M) and rounded to 5 decimals; shapes identical after simplification are dropped.
//
// Usage: node scripts/build_emt_shapes.cjs [gtfsDir]

const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src/data/emt-shapes');
const TOLERANCE_M = 5;

const newestFeed = () => {
  const dated = fs.readdirSync(projectRoot)
    .filter(name => /^\d{8}_\d{6}_EMT_Valencia$/.test(name))
    .filter(name => fs.existsSync(path.join(projectRoot, name, 'stops.txt')))
    .sort()
    .reverse();
  if (!dated.length) throw new Error('No EMT GTFS feed directory found (npm run fetch:gtfs:emt)');
  return path.join(projectRoot, dated[0]);
};

// Quote-aware split (route names may have quoted commas).
const splitCsvLine = (line) => {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; } else quoted = !quoted;
    } else if (c === ',' && !quoted) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
};

const parseCsv = (text) => {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const keys = splitCsvLine(head).map(s => s.trim());
  return lines.map((line) => {
    const parts = splitCsvLine(line);
    if (parts.length !== keys.length) throw new Error(`unexpected field count in "${line}"`);
    return Object.fromEntries(keys.map((k, i) => [k, parts[i].trim()]));
  });
};

// Douglas-Peucker on [lng, lat] points, in a local equirectangular metre frame.
const simplify = (pts, tolM) => {
  const lat0 = pts[0][1] * Math.PI / 180;
  const kx = 111320 * Math.cos(lat0);
  const ky = 110540;
  const xy = pts.map(([x, y]) => [x * kx, y * ky]);
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const dx = xy[b][0] - ax;
    const dy = xy[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const t = len2 ? Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2)) : 0;
      const d = Math.hypot(xy[i][0] - (ax + t * dx), xy[i][1] - (ay + t * dy));
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolM) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
};

module.exports = { simplify, TOLERANCE_M };
if (require.main !== module) return; // required as a library by fetch_metrobus.cjs

const feed = process.argv[2] ? path.resolve(process.argv[2]) : newestFeed();
const read = (f) => parseCsv(fs.readFileSync(path.join(feed, f), 'utf8'));

const shortName = new Map(read('routes.txt').map(r => [r.route_id, r.route_short_name]));
const shapeLine = new Map();
read('trips.txt').forEach((t) => {
  if (t.shape_id && shortName.has(t.route_id)) shapeLine.set(t.shape_id, shortName.get(t.route_id));
});

const raw = new Map();
read('shapes.txt').forEach((r) => {
  if (!shapeLine.has(r.shape_id)) return;
  if (!raw.has(r.shape_id)) raw.set(r.shape_id, []);
  raw.get(r.shape_id).push([Number(r.shape_pt_sequence), Number(r.shape_pt_lon), Number(r.shape_pt_lat)]);
});

const byLine = new Map();
raw.forEach((rows, id) => {
  rows.sort((a, b) => a[0] - b[0]);
  const pts = simplify(rows.map(([, lng, lat]) => [lng, lat]), TOLERANCE_M)
    .map(([lng, lat]) => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]);
  const line = shapeLine.get(id);
  if (!byLine.has(line)) byLine.set(line, new Map());
  byLine.get(line).set(JSON.stringify(pts), pts);
});

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
let bytes = 0;
let shapes = 0;
byLine.forEach((map, line) => {
  const body = JSON.stringify({ line, shapes: [...map.values()] });
  fs.writeFileSync(path.join(outDir, `L${line}.json`), body);
  bytes += Buffer.byteLength(body);
  shapes += map.size;
});
console.log(`${byLine.size} files, ${shapes} shapes (${(shapes / byLine.size).toFixed(1)}/line), ${bytes} bytes, tolerance ${TOLERANCE_M} m`);
