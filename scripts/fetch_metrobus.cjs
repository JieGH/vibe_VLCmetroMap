// Snapshots the MetroBus network from the Softour operator API (ADR-0018, #194) into src/data/metrobus/:
//   stops.json  [{ stopCode, stopName, coordinates: [lng, lat], lines: [short names] }]
//   lines.json  [{ id, shortName, longName, concesion, directions: [0, 1] }]
//   lines/<id>.json  { stops: { 0: [codes], 1: [codes] }, shapes: { 0: [[lng, lat]...], 1: [...] } }
// Stops outside src/data/map_region.json are dropped; a line stays while any stop is inside.
// Shapes are simplified like the EMT shapes. Requests run one at a time with a pause, one retry each. Rerunning overwrites the snapshot, so it is safe.
//
// Usage: node scripts/fetch_metrobus.cjs

const fs = require('fs');
const path = require('path');
const { simplify, TOLERANCE_M } = require('./build_emt_shapes.cjs');

const API = 'https://api.softoursistemas.com/metrobus';
const OUT_DIR = path.resolve(__dirname, '../src/data/metrobus');
const PAUSE_MS = 150;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const round5 = (n) => Number(n.toFixed(5));

const buildSnapshot = ({ stops, lines }, [west, south, east, north]) => {
  const inside = (s) => s.stop_lon >= west && s.stop_lon <= east && s.stop_lat >= south && s.stop_lat <= north;
  const kept = new Map(stops.filter(inside).map((s) => [String(s.stop_code), s]));
  const shortNames = new Map();
  const outLines = [];
  const details = {};

  lines.forEach(({ route, directions }) => {
    const dirs = Object.keys(directions);
    const stopsByDir = {};
    dirs.forEach((d) => { stopsByDir[d] = directions[d].stops.map((s) => String(s.stop_code)).filter((c) => kept.has(c)); });
    if (!dirs.some((d) => stopsByDir[d].length)) return;
    dirs.forEach((d) => stopsByDir[d].forEach((c) => {
      const set = shortNames.get(c) || [];
      if (!set.includes(route.route_short_name)) set.push(route.route_short_name);
      shortNames.set(c, set);
    }));
    outLines.push({ id: String(route.route_id), shortName: route.route_short_name, longName: route.route_long_name, concesion: route.concesion, directions: dirs.map(Number) });
    details[route.route_id] = { stops: stopsByDir, shapes: Object.fromEntries(dirs.map((d) => [d, directions[d].shape.length > 1 ? simplify(directions[d].shape, TOLERANCE_M).map(([x, y]) => [round5(x), round5(y)]) : directions[d].shape])) };
  });

  return {
    stops: [...kept.values()]
      .filter((s) => shortNames.has(String(s.stop_code)))
      .map((s) => ({ stopCode: String(s.stop_code), stopName: s.stop_name, coordinates: [round5(s.stop_lon), round5(s.stop_lat)], lines: shortNames.get(String(s.stop_code)) })),
    lines: outLines,
    details,
  };
};

const get = async (p, retry = true) => {
  try {
    const res = await fetch(`${API}${p}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${res.status} for ${p}`);
    const body = await res.json();
    await new Promise((r) => setTimeout(r, PAUSE_MS));
    return body;
  } catch (e) {
    if (!retry) throw e;
    await new Promise((r) => setTimeout(r, 1000));
    return get(p, false);
  }
};

const main = async () => {
  const bbox = require('../src/data/map_region.json').bbox;
  const routes = await get('/old/routes');
  const stops = await get('/old/stops');
  const seen = new Set();
  stops.forEach((s) => { if (seen.has(String(s.stop_code))) console.warn(`warning: /old/stops repeats stop_code ${s.stop_code}`); seen.add(String(s.stop_code)); });
  const lines = [];
  for (const route of routes) {
    const q = `concesion=${route.concesion}`;
    const first = await get(`/routes/${route.route_id}/stops?direction=0&${q}`);
    const directions = {};
    for (const d of first.availableDirections && first.availableDirections.length ? first.availableDirections : [0]) {
      const st = d === 0 ? first : await get(`/routes/${route.route_id}/stops?direction=${d}&${q}`);
      const sh = await get(`/routes/${route.route_id}/shapes/?direction=${d}&${q}`);
      const shape = sh.features.flatMap((f) => f.geometry.coordinates).map(([x, y]) => [round5(x), round5(y)]);
      directions[d] = { stops: st.stops, shape };
    }
    lines.push({ route, directions });
    console.log(`line ${route.route_short_name} (${lines.length}/${routes.length})`);
  }
  const snap = buildSnapshot({ stops, lines }, bbox);
  fs.rmSync(path.join(OUT_DIR, 'lines'), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_DIR, 'lines'), { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'stops.json'), JSON.stringify(snap.stops));
  fs.writeFileSync(path.join(OUT_DIR, 'lines.json'), JSON.stringify(snap.lines));
  Object.entries(snap.details).forEach(([id, d]) => fs.writeFileSync(path.join(OUT_DIR, 'lines', `${id}.json`), JSON.stringify(d)));
  console.log(`Wrote ${snap.stops.length} stops and ${snap.lines.length} lines to ${OUT_DIR}`);
};

module.exports = { buildSnapshot };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
