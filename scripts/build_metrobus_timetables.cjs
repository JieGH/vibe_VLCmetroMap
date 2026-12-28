// Builds the bundled MetroBus timetable (#204) from the operator API, in the shape of EMT's src/data/stop-timetables/:
//   calendar.json  { feedEnd, built: [YYYYMMDD], dates: { YYYYMMDD: [service] }, weekdays: { 0..6: [service] } }
//   L<line>.json   { line, patterns: [{ h, s, o, a? }], starts: { service: { patternIdx: [minute deltas] } } }  (`a`: Renfe only)
// <line> is the snapshot short name (stops.json "lines"). A pattern's stops follow src/data/metrobus/lines/<id>.json per
// direction, with a minute offset per stop, because the journey planner (#206) reads it. weekdays holds the service per
// weekday of the build week (0 = Sunday); the app uses `dates` for a day in the build week and `weekdays` after it.
//
// The API gives only per-stop departure lists, so trips are rebuilt by chaining: a trip starts at an unused row, then at each
// later stop takes the first unused row at or after the previous time (at most HOP_MAX minutes later; up to MAX_SKIP stops may
// be missing). A trip of one row cannot be placed and is dropped; the log counts them.
//
// Headsigns follow the LIVE spelling (src/data/metrobus-live-destinations.json, { line: { timetableHeadsign: liveName } }), so
// sameTerminus matches live estimations. Deliberately unmapped: 164 (live names both directions alike) and 110B (live "Hospital
// de Sagunt" may be a short-turn, not proven to be "Port de Sagunt").
//
// Patterns are keyed on headsign + stop sequence. Trips of one pattern differ by a minute or two at the stops, so each
// pattern keeps the median offset per stop (whole minutes, never decreasing); starts stay per trip at the first stop.
//
// Load on the API (one request per stop and day, sequential, PAUSE_MS between, browser User-Agent, one retry, 20 s timeout):
//   1. Sample: 7 consecutive Service Days from today at one stop per line (the first stop of its first direction), and
//      compare the days. Days with identical samples share one timetable (a service), so a day that differs on any line
//      is its own service. About 7 x (lines) requests, about 7 x 150 for the full network.
//   2. Sweep: every stop once per distinct service, on one representative date each (sample responses are reused).
// So a 7-day, 1,141-stop build costs about (7 x lines) + (services x 1,141) requests, not 7 x 1,141. One-off, not polling.
// Every raw answer is saved to .cache/metrobus-times/<YYYYMMDD>/<code>.json (gitignored) as it arrives and read back on a
// rerun, so a crash or a rebuild never refetches. --refetch ignores the cache. The output folder is replaced only at the end.
//
// Usage: node scripts/build_metrobus_timetables.cjs [--lines=161,160B] [--days=7] [--refetch] [--cache=dir]
//   npm run build:metrobus-timetables              (full run, hours)
//   npm run build:metrobus-timetables -- --lines=161,150,170A   (small run to check the format)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { weekdaysOf } = require('./lib/holidays.cjs');

const { PAUSE_MS, sleep, get } = require('./lib/metrobusApi.cjs');

const liveNames = require('../src/data/metrobus-live-destinations.json');
const liveHeadsign = (line, h) => liveNames[line]?.[h] ?? h;

const HOP_MAX = 20; // minutes between two consecutive stops of one trip
const MAX_SKIP = 2; // stops of a trip that may have no row

/** Rows of one /times response: min = minutes of the Service Day (hour keys run 04..30), last = terminus row. */
const parseTimes = (data) => {
  const out = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const [hour, list] of Object.entries(data)) {
    for (const r of Array.isArray(list) ? list : []) {
      const min = Number(hour) * 60 + Number(r.minute);
      if (Number.isNaN(min)) continue;
      out.push({ min, line: r.route_short_name, dir: r.direction_id, headsign: liveHeadsign(r.route_short_name, r.stop_headsign || r.direction || ''), last: Boolean(r.isLastStop) });
    }
  }
  return out.sort((a, b) => a.min - b.min);
};

/**
 * Rebuilds trips for one line direction. stops: ordered codes; byStop: Map code -> rows [{ min, headsign, last }] sorted by min.
 * Returns { trips: [{ start, headsign, stops, offsets }], dropped } where dropped counts rows that ended in no trip.
 */
const chainLine = (stops, byStop) => {
  const used = new Map(stops.map((c) => [c, new Set()]));
  const trips = [];
  let dropped = 0;
  stops.forEach((code, i) => {
    (byStop.get(code) || []).forEach((row, ri) => {
      if (used.get(code).has(ri)) return;
      used.get(code).add(ri);
      if (row.last) { dropped += 1; return; } // an arrival that no earlier trip claimed
      const trip = { start: row.min, headsign: row.headsign, stops: [code], offsets: [0] };
      let prev = row.min;
      let miss = 0;
      for (let j = i + 1; j < stops.length && miss <= MAX_SKIP; j += 1) {
        const rows = byStop.get(stops[j]) || [];
        const k = rows.findIndex((r, idx) => !used.get(stops[j]).has(idx) && r.min >= prev && r.min - prev <= HOP_MAX);
        if (k < 0) { miss += 1; continue; }
        used.get(stops[j]).add(k);
        miss = 0;
        prev = rows[k].min;
        trip.stops.push(stops[j]);
        trip.offsets.push(prev - trip.start);
        if (rows[k].last) break;
      }
      if (trip.stops.length >= 2) trips.push(trip); else dropped += 1;
    });
  });
  return { trips: trips.sort((a, b) => a.start - b.start), dropped };
};

/** Days with the same signature share a timetable. days: [{ key, sig }] in date order -> [{ id, rep, keys }]. */
const groupDays = (days) => {
  const groups = [];
  for (const d of days) {
    let g = groups.find((x) => x.sig === d.sig);
    if (!g) { g = { id: String(groups.length), sig: d.sig, rep: d.key, keys: [] }; groups.push(g); }
    g.keys.push(d.key);
  }
  return groups.map(({ id, rep, keys }) => ({ id, rep, keys }));
};

const median = (v) => {
  const a = [...v].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * Patterns and delta-coded starts for one line. perService: { service: [{ start, headsign, stops, offsets }] }.
 * A pattern is a headsign + stop sequence; its offsets are the median per stop over all its trips.
 */
const buildLineFile = (line, perService) => {
  const patterns = [];
  const index = new Map();
  const samples = []; // per pattern: offsets of every trip
  const arrivals = []; // per pattern: arrival offsets, only of trips that carry them (Renfe, #463)
  const starts = {};
  const numbers = {};
  for (const [service, trips] of Object.entries(perService)) {
    const lists = {};
    for (const t of trips) {
      const key = `${t.headsign}|${t.stops.join(' ')}`;
      if (!index.has(key)) { index.set(key, patterns.length); patterns.push({ h: t.headsign, s: t.stops.join(' ') }); samples.push([]); }
      const idx = index.get(key);
      samples[idx].push(t.offsets);
      if (t.arrivals) (arrivals[idx] ||= []).push(t.arrivals);
      (lists[idx] ||= []).push({ v: t.start, n: t.number });
    }
    for (const [idx, list] of Object.entries(lists)) {
      list.sort((x, y) => x.v - y.v);
      (starts[service] ||= {})[idx] = list.map(({ v }, i) => (i ? v - list[i - 1].v : v));
      // Optional train number per departure, parallel to starts (Renfe, #213); MetroBus trips carry none.
      if (list.some((x) => x.n)) ((numbers[service] ||= {})[idx] = list.map((x) => x.n ?? ''));
    }
  }
  patterns.forEach((p, i) => {
    let prev = 0;
    const o = samples[i][0].map((_, j) => (prev = Math.max(prev, Math.round(median(samples[i].map((x) => x[j]))))));
    p.o = o.join(' ');
    // `a` = arrival offsets, only where one differs from the departure; never outside [previous departure, departure].
    const a = arrivals[i] && o.map((dep, j) => Math.min(dep, Math.max(o[j - 1] ?? 0, Math.round(median(arrivals[i].map((x) => x[j]))))));
    if (a?.some((v, j) => v !== o[j])) p.a = a.join(' ');
  });
  return { line, patterns, starts, ...(Object.keys(numbers).length && { numbers }) };
};

/** Sample stops: the first stop of the first direction of each line, once each. firstStopOf: line -> code. */
const pickSample = (lines, firstStopOf) => [...new Set(lines.map(firstStopOf).filter(Boolean))];

const main = async () => {
  const { keyOf, dateOfKey } = await import('../src/utils/dayKey.js');
  const consecutiveDays = (from, n) => Array.from({ length: n }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const only = arg('lines')?.split(',');
  const nDays = Number(arg('days') || 7);
  const root = path.resolve(__dirname, '..');
  const outDir = path.join(root, 'src', 'data', 'metrobus-timetables');
  const lines = require('../src/data/metrobus/lines.json').filter((l) => !only || only.includes(l.shortName));
  const wanted = new Set(lines.map((l) => l.shortName));
  const stops = require('../src/data/metrobus/stops.json').map((s) => ({ ...s, lines: s.lines.filter((l) => wanted.has(l)) })).filter((s) => s.lines.length);
  const failed = new Set();
  const cache = new Map();
  const refetch = process.argv.includes('--refetch');
  const cacheDir = path.resolve(root, arg('cache') || '.cache/metrobus-times');
  const times = async (code, key) => {
    const id = `${key}|${code}`;
    if (!cache.has(id)) {
      const file = path.join(cacheDir, key, `${code}.json`);
      let body = null;
      if (!refetch && fs.existsSync(file)) body = JSON.parse(fs.readFileSync(file, 'utf8'));
      else {
        const res = await get(`/stops/code/${encodeURIComponent(code)}/times?date=${key}`);
        await sleep(PAUSE_MS);
        try { if (res.status === 200) body = JSON.parse(res.body); } catch { /* not JSON: counts as a failure */ }
        if (body !== null) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(body)); }
      }
      if (body === null) failed.add(id);
      cache.set(id, body === null ? null : parseTimes(body));
    }
    return cache.get(id);
  };

  const days = consecutiveDays(new Date(), nDays);
  const sample = pickSample(lines, (l) => { const d = require(`../src/data/metrobus/lines/${l.id}.json`); return d.stops[l.directions[0]]?.[0]; }).map((stopCode) => ({ stopCode }));
  console.log(`Sample: ${sample.length} stops (one per line) x ${nDays} days`);
  const daySigs = [];
  for (const d of days) {
    const key = keyOf(d);
    const parts = [];
    for (const s of sample) parts.push(JSON.stringify(await times(s.stopCode, key)));
    daySigs.push({ key, sig: crypto.createHash('sha1').update(parts.join('\n')).digest('hex') });
  }
  const groups = groupDays(daySigs);
  console.log(`Service groups: ${groups.map((g) => `#${g.id} [${g.keys.join(' ')}]`).join('; ')}`);

  for (const g of groups) {
    let n = 0;
    for (const s of stops) { await times(s.stopCode, g.rep); if (++n % 100 === 0) console.log(`service ${g.id}: ${n}/${stops.length}`); }
  }
  for (const id of [...failed]) { // one more pass over failures
    const [key, code] = id.split('|');
    cache.delete(id); failed.delete(id);
    await times(code, key);
  }
  if (failed.size) throw new Error(`No answer for ${failed.size} stop/day pairs, nothing written: ${[...failed].join(', ')}`);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const write = (file, data) => fs.writeFileSync(path.join(outDir, file), JSON.stringify(data));
  let dropped = 0; let tripCount = 0; let rowCount = 0;
  for (const l of lines) {
    const detail = require(`../src/data/metrobus/lines/${l.id}.json`);
    const perService = {};
    for (const g of groups) {
      perService[g.id] = [];
      for (const dir of l.directions) {
        const order = detail.stops[dir] || [];
        const byStop = new Map(order.map((c) => [c, (cache.get(`${g.rep}|${c}`) || []).filter((r) => r.line === l.shortName && r.dir === dir)]));
        const res = chainLine(order, byStop);
        perService[g.id].push(...res.trips);
        dropped += res.dropped; tripCount += res.trips.length; rowCount += [...byStop.values()].reduce((a, r) => a + r.length, 0);
      }
    }
    write(`L${l.shortName}.json`, buildLineFile(l.shortName, perService));
  }
  const dates = {};
  for (const g of groups) for (const key of g.keys) dates[key] = [g.id];
  const weekdays = weekdaysOf(dates);
  write('calendar.json', { feedEnd: daySigs.at(-1).key, built: daySigs.map((d) => d.key), dates, weekdays });
  console.log(`Wrote ${outDir}: ${lines.length} lines, ${tripCount} trips, ${rowCount} rows chained, ${dropped} rows dropped (unchainable)`);
};

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { parseTimes, chainLine, groupDays, buildLineFile, pickSample, median };
