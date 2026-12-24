// Builds the Stop Timetable data (#166) from the newest EMT GTFS feed.
//
// Output: src/data/stop-timetables/ (same shape as scripts/build_station_timetables.cjs)
//   calendar.json  { feedEnd, dates: { YYYYMMDD: [service] }, weekdays: { 0..6: [service] } }
//   L<line>.json   { line, patterns: [{ h, s, o }], starts: { service: { patternIdx: [minutes] } } }
// Lines are grouped by route_short_name (several route_ids share one). Services are
// renumbered "0", "1", ... to keep `dates` small. The calendar is calendar.txt weekday
// flags between start_date and end_date, then calendar_dates.txt (1 = add, 2 = remove), then the line 24 repair in main().
//
// Headsigns are renamed to the destination EMT's live SAE feed shows (e.g. "P. Ajuntament"),
// from scripts/emt-live-destinations.json ({ line: { gtfsHeadsign: liveName } }), sampled from
// SAE. A headsign missing there keeps its GTFS name and is listed in the build output.
//
// Usage: node scripts/build_stop_timetables.cjs [gtfsDir]

const fs = require('fs');
const path = require('path');

const { weekdaysOf } = require('./lib/holidays.cjs');

const projectRoot = path.resolve(__dirname, '..');

const newestFeed = () => {
  const dated = fs.readdirSync(projectRoot)
    .filter(name => /^\d{8}_\d{6}_EMT_Valencia$/.test(name))
    .filter(name => fs.existsSync(path.join(projectRoot, name, 'stops.txt')))
    .sort()
    .reverse();
  if (!dated.length) throw new Error('No EMT GTFS feed directory found (npm run fetch:gtfs:emt)');
  return path.join(projectRoot, dated[0]);
};

// Quote-aware split: stops.txt has quoted names with commas.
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

const DAY_FLAGS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const keyOf = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const dateOfKey = (k) => new Date(Number(k.slice(0, 4)), Number(k.slice(4, 6)) - 1, Number(k.slice(6, 8)));

/** { YYYYMMDD: [service_id] } from calendar rows and calendar_dates rows. */
const expandCalendar = (calendar, calendarDates) => {
  const dates = {};
  const add = (key, sid) => { const list = (dates[key] ||= []); if (!list.includes(sid)) list.push(sid); };
  for (const c of calendar) {
    for (let d = dateOfKey(c.start_date); keyOf(d) <= c.end_date; d.setDate(d.getDate() + 1)) {
      if (c[DAY_FLAGS[d.getDay()]] === '1') add(keyOf(d), c.service_id);
    }
  }
  for (const e of calendarDates) {
    if (e.exception_type === '1') add(e.date, e.service_id);
    else if (e.exception_type === '2' && dates[e.date]) dates[e.date] = dates[e.date].filter(s => s !== e.service_id);
  }
  for (const k of Object.keys(dates)) if (!dates[k].length) delete dates[k];
  return dates;
};

const toMinutes = (hhmmss) => {
  const [h, m] = hhmmss.split(':').map(Number);
  return h * 60 + m;
};

const main = () => {
  const gtfsDir = process.argv[2] || newestFeed();
  const outDir = path.join(projectRoot, 'src', 'data', 'stop-timetables');
  const read = (name) => parseCsv(fs.readFileSync(path.join(gtfsDir, name), 'utf8'));

  const dates = expandCalendar(read('calendar.txt'), read('calendar_dates.txt'));
  const feedEnd = Object.keys(dates).sort().pop();
  const lineOfRoute = Object.fromEntries(read('routes.txt').map(r => [r.route_id, r.route_short_name]));
  const trips = Object.fromEntries(read('trips.txt').map(t => [t.trip_id, t]));

  // The feed of 2026-12-23 lost line 24 on Fridays, Sundays, holidays and 15 to 17 December. As in the feed of 2026-12-10, Fridays run the Saturday
  // service and the other dates FES24: Saturday's stops at the start times of Monday to Thursday. Delete once a feed has line 24 on every date (#329).
  const SAB24 = '24_1068_603_0_2359_T001_Sab';
  const LAB24 = '24_1050_601_0_2359_T001_Lab';
  const FES24 = 'line 24, Sundays and holidays';
  const has24 = new Set(Object.values(trips).filter((t) => lineOfRoute[t.route_id] === '24').map((t) => t.service_id));
  if (has24.has(SAB24) && has24.has(LAB24)) for (const k of Object.keys(dates)) {
    if (!dates[k].some((sid) => has24.has(sid))) dates[k].push(dateOfKey(k).getDay() === 5 && k !== '20270101' ? SAB24 : FES24);
  }
  const serviceIds = new Map(); // GTFS service_id -> short id
  const shortId = (sid) => { if (!serviceIds.has(sid)) serviceIds.set(sid, String(serviceIds.size)); return serviceIds.get(sid); };
  for (const k of Object.keys(dates)) dates[k] = dates[k].map(shortId);

  const runs = {}; // trip_id -> [{ seq, stop, min }]
  for (const st of read('stop_times.txt')) {
    (runs[st.trip_id] ||= []).push({ seq: Number(st.stop_sequence), stop: st.stop_id, min: toMinutes(st.departure_time) });
  }

  const liveNames = JSON.parse(fs.readFileSync(path.join(__dirname, 'emt-live-destinations.json'), 'utf8'));
  const unmapped = new Set();
  const liveName = (line, h) => {
    const name = liveNames[line]?.[h];
    if (name === undefined) unmapped.add(`L${line} "${h}"`);
    return name ?? h;
  };
  const lines = {};
  for (const [tripId, run] of Object.entries(runs)) {
    const trip = trips[tripId];
    if (!trip || !serviceIds.has(trip.service_id)) continue; // trip never runs inside the feed range
    run.sort((a, b) => a.seq - b.seq);
    const start = run[0].min;
    const pattern = { h: liveName(lineOfRoute[trip.route_id], trip.trip_headsign), s: run.map(r => r.stop).join(' '), o: run.map(r => r.min - start).join(' ') };
    const line = (lines[lineOfRoute[trip.route_id]] ||= { patterns: [], index: new Map(), starts: {} });
    const key = JSON.stringify(pattern);
    if (!line.index.has(key)) { line.index.set(key, line.patterns.length); line.patterns.push(pattern); }
    const idx = line.index.get(key);
    (((line.starts[serviceIds.get(trip.service_id)] ||= {})[idx]) ||= []).push(start);
  }

  if (serviceIds.has(FES24)) {
    const { patterns, starts } = lines['24'];
    const lab = Object.entries(starts[serviceIds.get(LAB24)]);
    starts[serviceIds.get(FES24)] = Object.fromEntries(Object.keys(starts[serviceIds.get(SAB24)])
      .map((idx) => [idx, lab.filter(([i]) => patterns[i].h === patterns[idx].h).flatMap(([, list]) => list)]));
  }

  // src/data/emt-headsign-aliases.json is keyed by these headsigns: a generated feed that renames one must not silently drop its aliases (audit F0).
  const aliasData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'emt-headsign-aliases.json'), 'utf8'));
  const lostAliases = Object.entries(aliasData.aliases).flatMap(([line, byHead]) => Object.keys(byHead).filter((h) => !lines[line]?.patterns.some((p) => p.h === h)).map((h) => `L${line} "${h}"`));
  if (lostAliases.length) throw new Error(`emt-headsign-aliases.json names headsigns the generated timetables lack (rename them there or in emt-live-destinations.json): ${lostAliases.join(', ')}`);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const write = (file, data) => fs.writeFileSync(path.join(outDir, file), JSON.stringify(data));
  write('calendar.json', { feedEnd, dates, weekdays: weekdaysOf(dates) });
  for (const [line, { patterns, starts }] of Object.entries(lines)) {
    for (const byPattern of Object.values(starts)) {
      for (const [idx, list] of Object.entries(byPattern)) {
        list.sort((a, b) => a - b);
        byPattern[idx] = list.map((v, i) => (i ? v - list[i - 1] : v));
      }
    }
    write(`L${line}.json`, { line, patterns, starts });
  }
  let total = 0;
  for (const f of fs.readdirSync(outDir).sort()) total += fs.statSync(path.join(outDir, f)).size;
  if (unmapped.size) console.log(`Headsigns with no live name (kept as in GTFS; add them to emt-live-destinations.json): ${[...unmapped].join(', ')}`);
  console.log(`Wrote ${outDir}: ${fs.readdirSync(outDir).length} files, ${total} bytes (feed ${path.basename(gtfsDir)}, ends ${feedEnd})`);
};

if (require.main === module) main();
module.exports = { expandCalendar, weekdaysOf, splitCsvLine, newestFeed };
