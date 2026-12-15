// Builds the bundled MetroBus timetable (#204) from the operator API, in the shape of EMT's src/data/stop-timetables/:
//   calendar.json  { feedEnd, built: [YYYYMMDD], dates: { YYYYMMDD: [service] }, weekdays: { 0..6: [service] } }
//   L<line>.json   { line, patterns: [{ h, s, o }], starts: { service: { patternIdx: [minute deltas] } } }
// <line> is the snapshot short name (stops.json "lines"). A pattern's stops follow src/data/metrobus/lines/<id>.json per
// direction, with a minute offset per stop, because the journey planner (#206) reads it. weekdays holds the service per
// weekday of the build week (0 = Sunday); the app uses `dates` for a day in the build week and `weekdays` after it.
//
// The API gives only per-stop departure lists, so trips are rebuilt by chaining: a trip starts at an unused row, then at each
// later stop takes the first unused row at or after the previous time (at most HOP_MAX minutes later; up to MAX_SKIP stops may
// be missing). A trip of one row cannot be placed and is dropped; the log counts them.
//
// Load on the API (one request per stop and day, sequential, PAUSE_MS between, browser User-Agent, one retry, 20 s timeout):
//   1. Sample: 7 consecutive Service Days from today at a small sample of stops (the 5 busiest, then more until every line
//      is covered), and compare the days. Days with identical samples share one timetable (a service).
//   2. Sweep: every stop once per distinct service, on one representative date each (sample responses are reused).
// So a 7-day, 1,141-stop build costs about (7 x sample) + (services x 1,141) requests, not 7 x 1,141. One-off, not polling.
//
// Usage: node scripts/build_metrobus_timetables.cjs [--lines=161,160B] [--days=7]
//   npm run build:metrobus-timetables              (full run, hours)
//   npm run build:metrobus-timetables -- --lines=161,150,170A   (small run to check the format)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = 'https://api.softoursistemas.com/metrobus';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const PAUSE_MS = 300;
const TIMEOUT_MS = 20000; // busy stops answer in 5-8 s (#203)
const HOP_MAX = 20; // minutes between two consecutive stops of one trip
const MAX_SKIP = 2; // stops of a trip that may have no row
const SAMPLE_BUSIEST = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Rows of one /times response: min = minutes of the Service Day (hour keys run 04..30), last = terminus row. */
const parseTimes = (data) => {
  const out = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const [hour, list] of Object.entries(data)) {
    for (const r of Array.isArray(list) ? list : []) {
      const min = Number(hour) * 60 + Number(r.minute);
      if (Number.isNaN(min)) continue;
      out.push({ min, line: r.route_short_name, dir: r.direction_id, headsign: r.stop_headsign || r.direction || '', last: Boolean(r.isLastStop) });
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

/** Patterns and delta-coded starts for one line. perService: { service: [{ start, headsign, stops, offsets }] } */
const buildLineFile = (line, perService) => {
  const patterns = [];
  const index = new Map();
  const starts = {};
  for (const [service, trips] of Object.entries(perService)) {
    const lists = {};
    for (const t of trips) {
      const p = { h: t.headsign, s: t.stops.join(' '), o: t.offsets.join(' ') };
      const key = JSON.stringify(p);
      if (!index.has(key)) { index.set(key, patterns.length); patterns.push(p); }
      (lists[index.get(key)] ||= []).push(t.start);
    }
    for (const [idx, list] of Object.entries(lists)) {
      list.sort((a, b) => a - b);
      (starts[service] ||= {})[idx] = list.map((v, i) => (i ? v - list[i - 1] : v));
    }
  }
  return { line, patterns, starts };
};

const keyOf = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const consecutiveDays = (from, n) => Array.from({ length: n }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));

/** Sample stops: the busiest by line count, then stops added until every line is covered. */
const pickSample = (stops) => {
  const sorted = [...stops].sort((a, b) => b.lines.length - a.lines.length || a.stopCode.localeCompare(b.stopCode));
  const picked = sorted.slice(0, SAMPLE_BUSIEST);
  const covered = new Set(picked.flatMap((s) => s.lines));
  for (const s of sorted) if (s.lines.some((l) => !covered.has(l))) { picked.push(s); s.lines.forEach((l) => covered.add(l)); }
  return picked;
};

const get = async (p, retry = true) => {
  try {
    const res = await fetch(`${API}${p}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    if (!retry) return null;
    await sleep(1000);
    return get(p, false);
  }
};

const main = async () => {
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
  const times = async (code, key) => {
    const id = `${key}|${code}`;
    if (!cache.has(id)) {
      const body = await get(`/stops/code/${encodeURIComponent(code)}/times?date=${key}`);
      await sleep(PAUSE_MS);
      if (body === null) failed.add(id);
      cache.set(id, body === null ? null : parseTimes(body));
    }
    return cache.get(id);
  };

  const days = consecutiveDays(new Date(), nDays);
  const sample = pickSample(stops);
  console.log(`Sample: ${sample.length} stops x ${nDays} days`);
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
  const dates = {}; const weekdays = {};
  for (const g of groups) for (const key of g.keys) {
    dates[key] = [g.id];
    weekdays[new Date(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8))).getDay()] = [g.id];
  }
  write('calendar.json', { feedEnd: daySigs.at(-1).key, built: daySigs.map((d) => d.key), dates, weekdays });
  console.log(`Wrote ${outDir}: ${lines.length} lines, ${tripCount} trips, ${rowCount} rows chained, ${dropped} rows dropped (unchainable)`);
};

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { parseTimes, chainLine, groupDays, buildLineFile, pickSample };
