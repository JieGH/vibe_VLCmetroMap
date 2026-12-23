// Flight recorder (#308, roadmap #301): notes every change in Aena's Valencia boards and every landing and takeoff that ADS-B (adsb.fi) shows at VLC,
// so the Flight Board's accuracy can be measured later. Files in recordings/flights/ (git-ignored), one JSON object per line:
//   node scripts/record_flights.mjs              run until Ctrl-C (a restart continues from the files, nothing is overwritten)
//   node scripts/record_flights.mjs --hours 72   stop after that time
//   node scripts/record_flights.mjs --once       one read of each source, then exit (smoke run)
// aena.jsonl  (both boards every 60 s, only changes):
//   { t, src:'aena', ev:'new', type:'S'|'L', key, row }            first sight, the full Aena row
//   { t, src:'aena', ev:'chg', type, key, ch:{ field:[old,new] } }  only the changed fields (null = absent)
//   { t, src:'aena', ev:'gone', type, key }                        the row left the board
//   { t, src:'aena', ev:'lm', type, lm, older? }                   Last-Modified when it changes; older:true = an older cache server answered, nothing diffed
//   { t, src:'aena', ev:'odd', type, odd, status? }                a strange answer (not a list, empty, collapsed): kept out of the diff
//   key = type|date|airline|number|scheduled time|other airport (#n for an identical second row), so codeshares and other dates stay apart.
// adsb.jsonl (adsb.fi within 40 NM every 15 s):
//   { t, src:'adsb', ev:'land'|'takeoff', hex, cs, reg, type, lat, lon, alt, gs, prevT, prevAlt }   t = time of the aircraft's report
//   { t, src:'adsb', ev:'sighting', hex, cs, reg, type, first, last, n, pts:[[t,lat,lon,alt]] }     written when an aircraft is gone for 5 min or at exit; n = reports, pts about 1 a minute (to check matching by hand)
//   A sighting has an id: every 10 min the open sightings are written with open:true, the closing row has no open. Analysis keeps the LAST row per id,
//   so a crash or kill (the Mac sleeping and dying) loses at most 10 min of a sighting. lastPos = [t,lat,lon,alt,gs] of the last report; a repeated report (same position, time within 2 s) is not counted.
// beat.jsonl: { t, ev:'start'|'beat'|'stop'|'refused', pid, refused, changes, reads:{aena|adsb:{ok,failed,lastOk}} } every 60 s; a hole between beats is a gap (Mac asleep), nothing was read then.
//   reads = answers since the previous beat: ok = HTTP 200 with JSON, failed = timeout, connection error, other HTTP status or unreadable body; lastOk = time of the last ok. failed with ok 0 = outage, ok with no rows changed = calm.
// If a source answers 401, 403 or 429 it is not read again in this run (the other goes on); the run ends when both refused.
// Routes of callsigns are not looked up here (adsbdb data may not be copied); the analysis does that.
import fs from 'node:fs';
import { VLC, diffBoard, replay, isOlder, readAircraft, detect, forget, track, closeSightings, openSightings, newReads, countRead, takeReads } from './flightRecorderCore.mjs';

const DIR = 'recordings/flights';
const AENA_EVERY = 60000;
const ADSB_EVERY = 15000;
const SNAPSHOT_EVERY = 10 * 60000;
const BEAT_EVERY = 60000;
const ADSB_URL = `https://opendata.adsb.fi/api/v3/lat/${VLC.lat}/lon/${VLC.lon}/dist/40`;
const aenaUrl = (type) => `https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}&dosDias=si&t=${Date.now()}`; // unique: the plain address is cached
const log = (...a) => console.log(new Date().toISOString(), ...a);
const stats = { aena: 0, adsb: 0 };
const reads = newReads(['aena', 'adsb']);

const path = (name) => `${DIR}/${name}.jsonl`;
// The leading newline keeps a row readable after a line torn by a crash.
const append = (name, rows) => {
  if (!rows.length) return;
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(path(name), rows.map((r) => `\n${JSON.stringify(r)}\n`).join(''));
};
const readRows = (name) => (fs.existsSync(path(name)) ? fs.readFileSync(path(name), 'utf8').split('\n').filter(Boolean) : []).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); // a torn line is skipped

const refused = new Set();
const stopIfRefused = (res, src) => {
  if (![401, 403, 429].includes(res.status)) return false;
  refused.add(src);
  log(`${src} refuses us (HTTP ${res.status}), no more reads of it in this run`);
  append('beat', [{ t: Date.now(), ev: 'refused', src, status: res.status }]);
  return true;
};

// ---------- Aena ----------
const saved = readRows('aena').filter((r) => r.src === 'aena');
const boards = {}; const lastLm = {}; const collapseStreak = { S: 0, L: 0 };
for (const type of ['S', 'L']) {
  boards[type] = replay(saved.filter((r) => r.type === type));
  lastLm[type] = saved.filter((r) => r.type === type && r.ev === 'lm' && !r.older).at(-1)?.lm ?? null;
}

async function readAena(type) {
  let res; let json;
  try {
    res = await fetch(aenaUrl(type), { signal: AbortSignal.timeout(20000) });
    if (stopIfRefused(res, 'aena')) return countRead(reads, 'aena', false);
    json = res.ok ? await res.json() : null; // an error page or a decoy is not JSON: it becomes an odd row below
  } catch (e) { if (!res) { countRead(reads, 'aena', false); return log('aena', type, 'failed:', e.message); } }
  const t = Date.now();
  countRead(reads, 'aena', res.ok && json != null, t);
  const odd = (why, collapsed) => { log('aena', type, 'odd answer:', why); append('aena', [{ t, src: 'aena', ev: 'odd', type, odd: why, status: res.status }]); collapseStreak[type] = collapsed ? collapseStreak[type] + 1 : 0; };
  if (!res.ok) return odd(`HTTP ${res.status}`);
  const lm = res.headers.get('last-modified');
  const older = isOlder(lastLm[type], lm);
  if (lm && lm !== lastLm[type]) append('aena', [{ t, src: 'aena', ev: 'lm', type, lm, ...(older ? { older: true } : {}) }]);
  if (older) return log('aena', type, 'older Last-Modified, not compared:', lm);
  const d = diffBoard(type, boards[type], json, collapseStreak[type]);
  if (d.odd) return odd(d.odd, d.collapsed);
  collapseStreak[type] = 0;
  if (lm) lastLm[type] = lm;
  append('aena', d.events.map((e) => ({ t, src: 'aena', ...e }))); // before the board: a failed write is compared again next time
  boards[type] = d.next;
  stats.aena += d.events.length;
  log('aena', type, `${d.next.size} rows, ${d.events.length} changes`);
}
const aenaRound = async () => { await readAena('S'); if (!refused.has('aena')) await readAena('L'); };

// ---------- adsb.fi ----------
const lastReport = new Map(); const open = new Map();
async function readAdsb() {
  let res;
  try {
    res = await fetch(ADSB_URL, { signal: AbortSignal.timeout(10000) });
    if (stopIfRefused(res, 'adsb')) return countRead(reads, 'adsb', false);
    if (!res.ok) { countRead(reads, 'adsb', false); return log('adsb unexpected HTTP', res.status); }
    const body = await res.json();
    const now = Date.now();
    countRead(reads, 'adsb', true, now);
    const ac = readAircraft(body, now);
    const events = detect(lastReport, ac);
    forget(lastReport, now);
    track(open, ac);
    const rows = [...events, ...closeSightings(open, now)];
    append('adsb', rows);
    stats.adsb += rows.length;
    for (const e of events) log('adsb', e.ev, e.cs ?? e.hex);
    log('adsb', `${ac.length} aircraft`);
  } catch (e) { countRead(reads, 'adsb', false); log('adsb failed:', e.message); }
}

// ---------- loop ----------
const flush = () => append('adsb', closeSightings(open, Date.now(), true));
const sources = [{ name: 'aena', every: AENA_EVERY, run: aenaRound, busy: false }, { name: 'adsb', every: ADSB_EVERY, run: readAdsb, busy: false }];
const tick = async (s) => { // never two reads of one source at once: a slow answer skips the next tick
  if (s.busy || refused.has(s.name)) return;
  s.busy = true;
  try { await s.run(); } catch (e) { log(s.name, 'error:', e.message); } finally { s.busy = false; }
};
const beat = (ev = 'beat') => append('beat', [{ t: Date.now(), ev, pid: process.pid, refused: [...refused], changes: stats, reads: takeReads(reads) }]);
const safe = (what, fn) => { try { fn(); } catch (e) { log(what, 'error:', e.message); } }; // a full disk must not end a 7-day run
const stop = (why) => { log(why); safe('flush', flush); safe('beat', () => beat('stop')); process.exit(0); };

beat('start');
await Promise.all(sources.map(tick));
if (process.argv.includes('--once')) stop('once done');
const hours = Number(process.argv[process.argv.indexOf('--hours') + 1]);
const endAt = process.argv.includes('--hours') && hours > 0 ? Date.now() + hours * 3600000 : Infinity;
log(`recording to ${DIR}/ (aena every ${AENA_EVERY / 1000} s, adsb every ${ADSB_EVERY / 1000} s), Ctrl-C stops`);
for (const s of sources) setInterval(() => tick(s), s.every);
setInterval(() => safe('snapshot', () => append('adsb', openSightings(open, Date.now()))), SNAPSHOT_EVERY);
setInterval(() => {
  safe('beat', beat);
  if (refused.size === sources.length) stop('both sources refused, stopping');
  if (Date.now() >= endAt) stop('time is up');
}, BEAT_EVERY);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop('stopped'));
