// One-off audit (#203): calls /stops/code/{code}/times?date= once per snapshot stop and records what comes back.
// Not used by the app. Sequential with a pause, one retry, browser User-Agent. Run once, not on a schedule.
// Usage: node scripts/audit_metrobus_timetable.cjs [YYYYMMDD] [rawDir]
// Writes docs/research/metrobus-timetable-audit/results.csv and raw bodies (one file per stop) into rawDir.

const fs = require('fs');
const path = require('path');

const API = 'https://api.softoursistemas.com/metrobus';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const PAUSE_MS = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (p, retry = true) => {
  try {
    const res = await fetch(`${API}${p}`, { headers: { 'User-Agent': UA } });
    const body = await res.text();
    if (!res.ok && retry && res.status >= 500) throw new Error(String(res.status));
    return { status: res.status, body };
  } catch (e) {
    if (!retry) return { status: 0, body: String(e) };
    await sleep(1000);
    return get(p, false);
  }
};

/** Shape, row count, hour keys and line names of a timetable body. */
const describe = (body) => {
  let json;
  try { json = JSON.parse(body); } catch { return { shape: 'not-json', rows: 0, hours: [], lines: [], lastStop: 0 }; }
  if (Array.isArray(json)) return { shape: json.length ? 'array' : 'empty-array', rows: json.length, hours: [], lines: [], lastStop: 0 };
  if (!json || typeof json !== 'object') return { shape: typeof json, rows: 0, hours: [], lines: [], lastStop: 0 };
  const hours = Object.keys(json).sort();
  if (!hours.length) return { shape: 'empty-object', rows: 0, hours, lines: [], lastStop: 0 };
  const rows = hours.flatMap((h) => (Array.isArray(json[h]) ? json[h] : []));
  return {
    shape: hours.every((h) => /^\d\d$/.test(h)) ? 'hour-map' : 'other-object',
    rows: rows.length,
    hours,
    lines: [...new Set(rows.map((r) => r.route_short_name))].sort(),
    lastStop: rows.filter((r) => r.isLastStop).length,
  };
};

const main = async () => {
  const date = process.argv[2] || new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const rawDir = process.argv[3] || path.resolve(__dirname, '../docs/research/metrobus-timetable-audit/raw');
  fs.mkdirSync(rawDir, { recursive: true });
  const stops = require('../src/data/metrobus/stops.json');
  const idOf = new Map((await get('/old/stops').then((r) => JSON.parse(r.body))).map((s) => [String(s.stop_code), String(s.stop_id)]));
  const csv = ['stopCode,stopName,stopId,idDiffers,status,shape,rows,lastStopRows,hours,timetableLines,snapshotLines,missingLines,extraLines,idStatus,idRows,estStatus,estBuses,estLines'];
  const q = (v) => `"${String(v).replaceAll('"', '""')}"`;
  for (const [i, s] of stops.entries()) {
    const code = s.stopCode;
    const id = idOf.get(code) ?? '';
    const t = await get(`/stops/code/${encodeURIComponent(code)}/times?date=${date}`);
    fs.writeFileSync(path.join(rawDir, `${code}.times.json`), t.body);
    await sleep(PAUSE_MS);
    const d = describe(t.body);
    let idStatus = '', idRows = '';
    if (id && id !== code) {
      const r = await get(`/stops/code/${encodeURIComponent(id)}/times?date=${date}`);
      idStatus = r.status; idRows = describe(r.body).rows;
      await sleep(PAUSE_MS);
    }
    const e = await get(`/estimacion/ocupacion/${encodeURIComponent(code)}`);
    fs.writeFileSync(path.join(rawDir, `${code}.est.json`), e.body);
    await sleep(PAUSE_MS);
    let est = [];
    try { est = JSON.parse(e.body); } catch { /* keep [] */ }
    est = Array.isArray(est) ? est : [];
    const buses = est.reduce((n, l) => n + (l.estimations?.length ?? 0), 0);
    csv.push([
      code, q(s.stopName), id, id && id !== code, t.status, d.shape, d.rows, d.lastStop, d.hours.length ? `${d.hours[0]}-${d.hours.at(-1)}` : '',
      q(d.lines.join(' ')), q(s.lines.join(' ')), q(s.lines.filter((l) => !d.lines.includes(l)).join(' ')), q(d.lines.filter((l) => !s.lines.includes(l)).join(' ')),
      idStatus, idRows, e.status, buses, q(est.map((l) => l.line).join(' ')),
    ].join(','));
    if ((i + 1) % 100 === 0) console.log(`${i + 1}/${stops.length}`);
  }
  fs.writeFileSync(path.resolve(__dirname, '../docs/research/metrobus-timetable-audit/results.csv'), csv.join('\n') + '\n');
  console.log(`Wrote results.csv for ${stops.length} stops, date ${date}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
