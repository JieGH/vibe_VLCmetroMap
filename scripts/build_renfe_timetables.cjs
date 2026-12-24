// Builds the bundled Renfe data (#213, ADR-0020) from two national GTFS feeds into src/data/renfe/:
//   stations.json  [{ id: "renfe:<stop_id>", name, lat, lon, lines: ["C1", ...], allTrains?: true }]
//   shapes.json    { "40_C1": { line, coords: [[lon, lat], ...] }, ... }  (Douglas-Peucker, 3 m, like metro_lines.json)
//   calendar.json  and L<line>.json  in the MetroBus format (see build_metrobus_timetables.cjs); pattern stops are bare
//                  stop_ids, so a station is `renfe:` + the id.
//
// Inputs are refetchable (ADR-0003) and live in the gitignored .cache/renfe/. stop_times.txt is 277 MB in the Cercanias
// file, so it is streamed line by line and only rows of kept trips are held.
//   - Cercanias GTFS (fomento_transit.zip): only routes of nucleo 40 (Valencia: C1, C2, C3, C5, C6).
//   - AV/LD GTFS (google_transit.zip): only routes named Regional, only stops inside the Cercanias box (the bounding box of
//     the nucleo 40 stops). A regional trip is filed under the Cercanias line sharing most of its in-box stops (its corridor).
// Usage: node scripts/build_renfe_timetables.cjs [--refetch]

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const crypto = require('crypto');
const { lastOrdinaryByWeekday } = require('./lib/holidays.cjs');
const { execFileSync } = require('child_process');
const { buildLineFile } = require('./build_metrobus_timetables.cjs');

const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'renfe');
const OUT = path.join(ROOT, 'src', 'data', 'renfe');
const FEEDS = {
  cer: 'https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip',
  avld: 'https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip',
};
const NUCLEO = '40';
const ALL_TRAINS_STOPS = ['65000', '03216']; // Valencia-Estacio del Nord, Valencia Joaquin Sorolla
// The basemap draws Sorolla's station 184 m from Renfe's feed point; use the map's, so there is one place, not two (#281, read from public/basemap tiles).
const MAP_POINTS = { '03216': { lat: 39.460045, lon: -0.381206 } };
const SHAPE_TOLERANCE_M = 3;

/** One CSV line to trimmed fields; the feeds pad fields with spaces and a few names are quoted. */
const parseCsvLine = (line) => {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
};

/** GTFS time (hours may pass 24) to whole minutes of the Service Day. */
const toMinutes = (t) => { const [h, m] = t.split(':'); return Number(h) * 60 + Number(m); };

/** The Cercanias line whose stops share most with the trip's; a tie goes to the smaller line, then the name. null if none. */
const corridorFor = (stopIds, lineSets) => {
  let best = null; let bestScore = 0;
  for (const [line, set] of Object.entries(lineSets).sort(([a], [b]) => a.localeCompare(b))) {
    const score = stopIds.filter((s) => set.has(s)).length;
    if (score > bestScore || (score === bestScore && score > 0 && set.size < lineSets[best].size)) { best = line; bestScore = score; }
  }
  return best;
};

/**
 * One physical train can appear twice on a line and day: as a Cercanias trip and as a Regional trip mapped onto the same
 * line, or as an exact copy. Keeps the Cercanias trip and records the dropped one's number as an alternate ("35419|14419")
 * so a live train reporting under either number still joins. A Regional trip is a duplicate when it has 2 or more shared
 * stops (and, unless the other is a Cercanias trip, the same headsign), the first shared stop within 1 minute, the last within 2 and every other
 * within 5 (the feeds book dwell times differently, e.g. 18093 vs 30722 at 65300, 14415 vs 35415 at 69002).
 * Of two Regional trips the one with more stops is kept, so no station falls off the map; a Cercanias trip always wins.
 */
const dedupeTrips = (trips) => {
  const at = (t) => new Map(t.stops.map((id, i) => [id, t.start + t.offsets[i]]));
  const within = (a, b) => a.stops.every((id) => b.stops.includes(id));
  const out = []; const times = new Map();
  for (const t of [...trips].sort((a, b) => Number(b.service.startsWith('c:')) - Number(a.service.startsWith('c:')))) {
    const mine = at(t);
    const same = out.find((o) => {
      // A Regional trip names its terminus differently from its Cercanias twin (Vinaros / Tortosa), so only time decides.
      const regionalTwin = t.service.startsWith('r:') && o.service.startsWith('c:');
      if (o.line !== t.line || (o.headsign !== t.headsign && !regionalTwin)) return false;
      if (o.start === t.start && o.stops.join(' ') === t.stops.join(' ') && o.offsets.join(' ') === t.offsets.join(' ')) return true;
      if (!t.service.startsWith('r:')) return false;
      if (!o.service.startsWith('c:') && !within(t, o) && !within(o, t)) return false;
      const theirs = times.get(o);
      const shared = [...mine].filter(([id]) => theirs.has(id));
      const gap = ([id, m]) => Math.abs(m - theirs.get(id));
      return shared.length >= 2 && gap(shared[0]) <= 1 && gap(shared.at(-1)) <= 2 && shared.every((x) => gap(x) <= 5);
    });
    if (!same) { out.push(t); times.set(t, mine); continue; }
    const keep = same.service.startsWith('c:') || within(t, same) ? same : t;
    const other = keep === t ? same : t;
    keep.number = [...new Set([...String(keep.number ?? '').split('|'), ...String(other.number ?? '').split('|')].filter(Boolean))].join('|');
    if (keep === t) { out[out.indexOf(same)] = t; times.set(t, mine); }
  }
  return out;
};

/** A Regional trip left over after dedupe keeps its stops on the map, but its numbers get an "R" (REGIONAL_TAG in renfeTrainNumber.js) so no board lists it. */
const tagLeftoverRegional = (trips) => trips.map((t) => (t.service.startsWith('r:') ? { ...t, number: t.number.split('|').map((n) => `R${n}`).join('|') } : t));

/** Streams a GTFS table: calls onRow(rowObject) per line. */
const eachRow = async (file, onRow) => {
  let head = null;
  for await (const raw of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    if (!raw) continue;
    const f = parseCsvLine(raw);
    if (!head) { head = f; continue; }
    const row = {};
    head.forEach((h, i) => { row[h] = f[i]; });
    onRow(row);
  }
};

const fetchFeed = async (key, refetch) => {
  const dir = path.join(CACHE, key);
  if (!refetch && fs.existsSync(path.join(dir, 'stop_times.txt'))) return dir;
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(CACHE, `${key}.zip`);
  const res = await fetch(FEEDS[key], { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${FEEDS[key]}: HTTP ${res.status}`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync('unzip', ['-oq', zip, '-d', dir]);
  return dir;
};

// Douglas-Peucker on a local metre grid, as scripts/simplify_line_geometry.cjs does for the metro lines.
const simplify = (pts, tol) => {
  if (pts.length < 3) return pts;
  const mx = 111320 * Math.cos((pts[0][1] * Math.PI) / 180);
  const xy = (p) => [p[0] * mx, p[1] * 111320];
  const [ax, ay] = xy(pts[0]); const [bx, by] = xy(pts.at(-1));
  const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
  let worst = 0; let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = xy(pts[i]);
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2)) : 0;
    const d = Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
    if (d > worst) { worst = d; idx = i; }
  }
  if (worst <= tol) return [pts[0], pts.at(-1)];
  return simplify(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplify(pts.slice(idx), tol));
};

const dayKey = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const keyDate = (k) => new Date(Number(k.slice(0, 4)), Number(k.slice(4, 6)) - 1, Number(k.slice(6, 8)));

/** Collects trips (id -> { service, line, stops: [{ id, min }] }) from stop_times for the trips in `tripInfo`. */
const readStopTimes = async (file, tripInfo) => {
  const times = new Map();
  await eachRow(file, (r) => {
    if (!tripInfo.has(r.trip_id)) return;
    if (!times.has(r.trip_id)) times.set(r.trip_id, []);
    times.get(r.trip_id).push({ seq: Number(r.stop_sequence), id: r.stop_id, min: toMinutes(r.departure_time || r.arrival_time) });
  });
  for (const list of times.values()) list.sort((a, b) => a.seq - b.seq);
  return times;
};

const main = async () => {
  const { trainNumber } = await import('../src/utils/renfeTrainNumber.js');
  const refetch = process.argv.includes('--refetch');
  const cer = await fetchFeed('cer', refetch);
  const avld = await fetchFeed('avld', refetch);

  // Cercanias nucleo 40
  const routeLine = new Map();
  await eachRow(path.join(cer, 'routes.txt'), (r) => { if (r.route_id.startsWith(NUCLEO)) routeLine.set(r.route_id, r.route_short_name); });
  const cerTrips = new Map();
  await eachRow(path.join(cer, 'trips.txt'), (r) => {
    if (!routeLine.has(r.route_id)) return;
    cerTrips.set(r.trip_id, { service: `c:${r.service_id}`, line: routeLine.get(r.route_id) });
  });
  const cerTimes = await readStopTimes(path.join(cer, 'stop_times.txt'), cerTrips);
  const cerStopNames = new Map();
  await eachRow(path.join(cer, 'stops.txt'), (r) => cerStopNames.set(r.stop_id, r));

  const lineSets = {};
  for (const [id, list] of cerTimes) { const s = (lineSets[cerTrips.get(id).line] ||= new Set()); list.forEach((x) => s.add(x.id)); }
  const cerStopIds = new Set(Object.values(lineSets).flatMap((s) => [...s]));
  const lats = [...cerStopIds].map((i) => Number(cerStopNames.get(i).stop_lat));
  const lons = [...cerStopIds].map((i) => Number(cerStopNames.get(i).stop_lon));
  const box = { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) };
  const inBox = (lat, lon) => lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;

  // Regional trips of AV/LD
  const regRoutes = new Set();
  await eachRow(path.join(avld, 'routes.txt'), (r) => { if (r.route_short_name === 'Regional') regRoutes.add(r.route_id); });
  const regTrips = new Map();
  await eachRow(path.join(avld, 'trips.txt'), (r) => { if (regRoutes.has(r.route_id)) regTrips.set(r.trip_id, { service: `r:${r.service_id}` }); });
  const regTimes = await readStopTimes(path.join(avld, 'stop_times.txt'), regTrips);
  const avldStops = new Map();
  await eachRow(path.join(avld, 'stops.txt'), (r) => avldStops.set(r.stop_id, r));
  const stopInfo = (id) => cerStopNames.get(id) || avldStops.get(id);

  // One entry per kept trip: { service, line, headsign, stops: [ids], offsets }
  const kept = [];
  const addTrip = (service, line, list, number) => {
    const first = list[0].min;
    kept.push({ service, line, headsign: '', stops: list.map((x) => x.id), offsets: list.map((x) => Math.max(0, x.min - first)), start: first, number });
  };
  const terminus = (list) => stopInfo(list.at(-1).id)?.stop_name || '';
  for (const [id, list] of cerTimes) {
    if (list.length < 2) continue;
    addTrip(cerTrips.get(id).service, cerTrips.get(id).line, list, trainNumber(id));
    kept.at(-1).headsign = terminus(list);
  }
  let regDropped = 0; let regKept = 0;
  for (const [id, full] of regTimes) {
    const list = full.filter((x) => { const s = avldStops.get(x.id); return s && inBox(Number(s.stop_lat), Number(s.stop_lon)); });
    const line = list.length >= 2 ? corridorFor(list.map((x) => x.id), lineSets) : null;
    if (!line) { regDropped++; continue; }
    addTrip(regTrips.get(id).service, line, list, trainNumber(id));
    kept.at(-1).headsign = terminus(full);
    regKept++;
  }

  // Calendar: dates of the Cercanias feed, services of both feeds
  const days = { 0: 'sunday', 1: 'monday', 2: 'tuesday', 3: 'wednesday', 4: 'thursday', 5: 'friday', 6: 'saturday' };
  const rules = new Map();
  for (const [dir, prefix] of [[cer, 'c:'], [avld, 'r:']]) {
    await eachRow(path.join(dir, 'calendar.txt'), (r) => rules.set(prefix + r.service_id, { ...r, add: new Set(), del: new Set() }));
    if (fs.existsSync(path.join(dir, 'calendar_dates.txt'))) {
      await eachRow(path.join(dir, 'calendar_dates.txt'), (r) => { const x = rules.get(prefix + r.service_id); if (x) (r.exception_type === '1' ? x.add : x.del).add(r.date); });
    }
  }
  const cerRules = [...rules].filter(([k]) => k.startsWith('c:')).map(([, v]) => v);
  const first = cerRules.map((r) => r.start_date).sort()[0];
  const last = cerRules.map((r) => r.end_date).sort().at(-1);
  const byService = new Map();
  for (const t of kept) { if (!byService.has(t.service)) byService.set(t.service, []); byService.get(t.service).push(t); }
  const runs = (svc, key) => {
    const r = rules.get(svc);
    if (!r) return false;
    if (r.del.has(key)) return false;
    return r.add.has(key) || (key >= r.start_date && key <= r.end_date && r[days[keyDate(key).getDay()]] === '1');
  };
  const deduped = new Map();
  const sigs = []; const sigOf = new Map(); const dates = {}; const built = []; const repOf = {};
  for (let d = keyDate(first); dayKey(d) <= last; d.setDate(d.getDate() + 1)) {
    const key = dayKey(d);
    const running = [...byService].filter(([svc]) => runs(svc, key));
    const runKey = running.map(([svc]) => svc).sort().join();
    if (!deduped.has(runKey)) deduped.set(runKey, tagLeftoverRegional(dedupeTrips(running.flatMap(([, t]) => t.map((x) => ({ ...x }))))));
    const trips = deduped.get(runKey);
    const sig = crypto.createHash('sha1').update(JSON.stringify(trips.map((t) => [t.line, t.start, t.headsign, t.stops, t.offsets, t.number]).sort())).digest('hex');
    if (!sigOf.has(sig)) { sigOf.set(sig, String(sigs.length)); sigs.push(sig); repOf[sigOf.get(sig)] = trips; }
    dates[key] = [sigOf.get(sig)]; built.push(key);
  }
  const weekdays = Object.fromEntries(Object.entries(lastOrdinaryByWeekday(built, (k) => keyDate(k).getDay())).map(([d, k]) => [d, dates[k]]));

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const write = (file, data) => fs.writeFileSync(path.join(OUT, file), JSON.stringify(data));
  const lineStations = {};
  for (const line of Object.keys(lineSets).sort()) {
    const perService = {};
    for (const [svc, trips] of Object.entries(repOf)) perService[svc] = trips.filter((t) => t.line === line);
    const file = buildLineFile(line, perService);
    // A station gets the line only from patterns with a Cercanias trip (Regional trips are tagged R); Regional-only stations get lines: [].
    const cerPatterns = new Set(Object.values(file.numbers || {}).flatMap((byIdx) => Object.entries(byIdx).filter(([, ns]) => ns.some((n) => n.split('|').some((x) => x && !x.startsWith('R')))).map(([i]) => Number(i))));
    file.patterns.forEach((p, i) => p.s.split(' ').forEach((id) => { const set = (lineStations[id] ||= new Set()); if (cerPatterns.has(i)) set.add(line); }));
    write(`L${line}.json`, file);
  }
  write('calendar.json', { feedEnd: built.at(-1), built, dates, weekdays });

  const stations = Object.entries(lineStations).map(([id, ls]) => {
    const s = stopInfo(id);
    return { id: `renfe:${id}`, name: s.stop_name, lat: Number(s.stop_lat), lon: Number(s.stop_lon), lines: [...ls].sort() };
  });
  // All-trains stations (#268, ADR-0024): Nord keeps its Cercanias lines; Sorolla (AV/LD only) has none and is no planner stop.
  for (const id of ALL_TRAINS_STOPS) {
    const found = stations.find((s) => s.id === `renfe:${id}`);
    if (found) found.allTrains = true;
    else { const s = stopInfo(id); stations.push({ id: `renfe:${id}`, name: s.stop_name, lat: Number(s.stop_lat), lon: Number(s.stop_lon), lines: [], allTrains: true }); }
  }
  for (const [id, point] of Object.entries(MAP_POINTS)) Object.assign(stations.find((s) => s.id === `renfe:${id}`), point);
  stations.sort((a, b) => a.id.localeCompare(b.id));
  write('stations.json', stations);

  const pts = {};
  await eachRow(path.join(cer, 'shapes.txt'), (r) => {
    if (!r.shape_id.startsWith(`${NUCLEO}_C`)) return;
    (pts[r.shape_id] ||= []).push([Number(r.shape_pt_sequence), Number(r.shape_pt_lon), Number(r.shape_pt_lat)]);
  });
  const shapes = {};
  for (const id of Object.keys(pts).sort()) {
    const coords = pts[id].sort((a, b) => a[0] - b[0]).map(([, lon, lat]) => [lon, lat]);
    shapes[id] = { line: id.slice(NUCLEO.length + 1).split('_')[0], coords: simplify(coords, SHAPE_TOLERANCE_M).map(([lon, lat]) => [+lon.toFixed(5), +lat.toFixed(5)]) };
  }
  write('shapes.json', shapes);

  const size = (f) => `${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KB`;
  console.log(`Box ${JSON.stringify(box)}`);
  console.log(`Wrote ${OUT}: ${stations.length} stations, ${Object.keys(shapes).length} shapes, ${sigs.length} services over ${built.length} days (${first}-${last})`);
  console.log(`Trips kept: ${kept.length - regKept} Cercanias + ${regKept} regional (${regDropped} regional trips dropped, under 2 in-box stops)`);
  for (const f of fs.readdirSync(OUT)) console.log(`  ${f} ${size(f)}`);
};

module.exports = { dedupeTrips, corridorFor, parseCsvLine, toMinutes };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
