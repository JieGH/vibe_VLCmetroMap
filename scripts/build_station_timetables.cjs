// Builds the Station Timetable data (#165) from the newest Metro GTFS feed.
//
// Output: src/data/station-timetables/
//   calendar.json  { feedEnd, dates: { YYYYMMDD: [service_id] }, stops: { stop_id: name } }
//   L<line>.json   { line, patterns: [{ h, s, o }], starts: { service_id: { patternIdx: [minutes] } } }
//
// A pattern is one distinct run of a Line: headsign `h`, ordered stop_ids `s` and
// minutes since the trip's first departure `o` per stop. A Line has a few dozen
// patterns but thousands of trips, so each trip is stored as just its start time
// under its service_id and pattern; start times are delta-encoded (first absolute).
// calendar_dates.txt is the only service calendar: calendar.txt carries no weekday
// flags in this feed. Times past 24:00 are kept as-is (minutes >= 1440).
//
// Usage: node scripts/build_station_timetables.cjs [gtfsDir]

const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');

// Newest feed wins (ADR-0003).
const newestFeed = () => {
  const dated = fs.readdirSync(projectRoot)
    .filter(name => /^\d{8}_\d{6}_Metro_Valencia$/.test(name))
    .filter(name => fs.existsSync(path.join(projectRoot, name, 'stops.txt')))
    .sort()
    .reverse();
  if (!dated.length) throw new Error('No GTFS feed directory found in the project root');
  return path.join(projectRoot, dated[0]);
};

const gtfsDir = process.argv[2] || newestFeed();
const outDir = path.join(projectRoot, 'src', 'data', 'station-timetables');

const readCsv = (name) => {
  const [head, ...lines] = fs.readFileSync(path.join(gtfsDir, name), 'utf8').trim().split(/\r?\n/);
  const keys = head.split(',').map(s => s.trim());
  return lines.map((line) => {
    const parts = line.split(',');
    if (parts.length !== keys.length) throw new Error(`${name}: unexpected field count in "${line}"`);
    return Object.fromEntries(keys.map((k, i) => [k, parts[i].trim()]));
  });
};

const toMinutes = (hhmmss) => {
  const [h, m] = hhmmss.split(':').map(Number);
  return h * 60 + m;
};

const stops = Object.fromEntries(readCsv('stops.txt').map(s => [s.stop_id, s.stop_name]));
const lineOfRoute = Object.fromEntries(readCsv('routes.txt').map(r => [r.route_id, r.route_short_name]));
const trips = Object.fromEntries(readCsv('trips.txt').map(t => [t.trip_id, t]));

const dates = {};
for (const c of readCsv('calendar_dates.txt')) {
  if (c.exception_type === '1') (dates[c.date] ||= []).push(c.service_id);
}
const feedEnd = Object.keys(dates).sort().pop();

// trip_id -> [{ stop_id, min }] in stop order
const runs = {};
for (const st of readCsv('stop_times.txt')) {
  if (!stops[st.stop_id]) throw new Error(`stop_times references unknown stop ${st.stop_id}`);
  (runs[st.trip_id] ||= []).push({ seq: Number(st.stop_sequence), stop: st.stop_id, min: toMinutes(st.departure_time) });
}

const lines = {};
for (const [tripId, run] of Object.entries(runs)) {
  const trip = trips[tripId];
  if (!trip) continue;
  run.sort((a, b) => a.seq - b.seq);
  const start = run[0].min;
  const pattern = { h: trip.trip_headsign, s: run.map(r => r.stop).join(' '), o: run.map(r => r.min - start).join(' ') };
  const line = (lines[lineOfRoute[trip.route_id]] ||= { patterns: [], index: new Map(), starts: {} });
  const key = JSON.stringify(pattern);
  if (!line.index.has(key)) { line.index.set(key, line.patterns.length); line.patterns.push(pattern); }
  const idx = line.index.get(key);
  (((line.starts[trip.service_id] ||= {})[idx]) ||= []).push(start);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const write = (file, data) => fs.writeFileSync(path.join(outDir, file), JSON.stringify(data));

write('calendar.json', { feedEnd, dates, stops });
for (const [line, { patterns, starts }] of Object.entries(lines)) {
  for (const byPattern of Object.values(starts)) {
    for (const [idx, list] of Object.entries(byPattern)) {
      list.sort((a, b) => a - b);
      byPattern[idx] = list.map((v, i) => (i ? v - list[i - 1] : v));
    }
  }
  write(`L${line}.json`, { line, patterns, starts });
}

for (const f of fs.readdirSync(outDir).sort()) {
  console.log(f.padEnd(14), fs.statSync(path.join(outDir, f)).size, 'bytes');
}
console.log('Wrote', outDir, `(feed ${path.basename(gtfsDir)}, ends ${feedEnd})`);
