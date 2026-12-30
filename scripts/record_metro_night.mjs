// All-night recorder (#494, roadmap #491): every 2 minutes asks FGV's live arrivals for five Stations and appends every answer, empty ones too, to
// recordings/metro-night/<stationId>.jsonl (git-ignored). Every 10 minutes it saves Metrovalencia's notices to notice.jsonl there, only when they changed.
//   node scripts/record_metro_night.mjs --from 2026-12-31T23:00 --to 2027-01-01T08:00   wait, record, exit (times without a zone are local)
//   node scripts/record_metro_night.mjs --once                                          one round now, then exit (smoke run)
//   node scripts/record_metro_night.mjs --summary                                       what the files say, per Station, Line and half hour
// The Mac must stay awake: run it under `caffeinate -i`.
// Stations (all Lines 1-10):  17 Àngel Guimerà L1 2 3 5 9   12 Benimaclet L3 4 5 6 7 9   115 Marítim L5 6 7 8
//                             55 Empalme L1 2 4             190 Alacant L10
// FGV gives at most 8 trains per Station, so at a busy interchange a Line without trains in one answer is not proof that none runs.
// Rows: { t, id, status, body } for an answer (body: the JSON, or the first 2000 characters of anything else); { t, id, error } for none, not retried.
// If FGV refuses us (401, 403, 429) the run ends: we do not work around it.
import fs from 'node:fs';
import { summarise, allNightSeen } from './metroNightCore.mjs';

const DIR = 'recordings/metro-night';
const STATIONS = [
  { id: 17, name: 'Àngel Guimerà', lines: [1, 2, 3, 5, 9] },
  { id: 12, name: 'Benimaclet', lines: [3, 4, 5, 6, 7, 9] },
  { id: 115, name: 'Marítim', lines: [5, 6, 7, 8] },
  { id: 55, name: 'Empalme', lines: [1, 2, 4] },
  { id: 190, name: 'Alacant', lines: [10] },
];
const EVERY_MS = 2 * 60000;
const NOTICE_EVERY_MS = 10 * 60000;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// The leading newline keeps a row readable after a line torn by a crash. The folder is made again if it went missing.
const append = (name, row) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(`${DIR}/${name}.jsonl`, `\n${JSON.stringify(row)}\n`);
};
const read = (name) => {
  const path = `${DIR}/${name}.jsonl`;
  if (!fs.existsSync(path)) return [];
  return fs.readFileSync(path, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
};

async function station({ id }) {
  let res; let raw;
  try {
    res = await fetch(`https://www.fgv.es/fgv/app/es/api/v1/V/horarios-prevision-3/${id}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    raw = await res.text();
  } catch (e) {
    append(id, { t: Date.now(), id, error: e.message });
    return log(id, 'failed:', e.message);
  }
  let body;
  try { body = JSON.parse(raw); } catch { body = raw.slice(0, 2000); }
  append(id, { t: Date.now(), id, status: res.status, body });
  log(id, res.status, Array.isArray(body?.previsiones) ? `${body.previsiones.flatMap((p) => p.trains ?? []).length} trains` : 'unexpected answer');
  if ([401, 403, 429].includes(res.status)) { log('FGV refuses us, stopping'); process.exit(3); }
}

let lastNotices = JSON.stringify(read('notice').at(-1)?.notices);
async function notice() {
  try {
    const res = await fetch('https://xarxa.net/api/service-status', { signal: AbortSignal.timeout(20000) });
    const m = (await res.json()).networks?.metrovalencia;
    if (!Array.isArray(m?.notices)) return log('notice: no data'); // not the same as "no notices"
    const text = JSON.stringify(m.notices);
    if (text === lastNotices) return log('notice: unchanged');
    append('notice', { t: Date.now(), ...m });
    lastNotices = text;
    log('notice: saved', m.notices.length);
  } catch (e) { log('notice failed:', e.message); }
}

let noticeDue = 0;
async function round() {
  try {
    if (Date.now() >= noticeDue) { noticeDue = Date.now() + NOTICE_EVERY_MS - 5000; await notice(); }
    for (const s of STATIONS) await station(s);
  } catch (e) { log('error:', e.message); } // a write error is logged, the next round tries again
}

function printSummary() {
  const clock = (t) => new Date(t).toLocaleString('sv-SE').slice(0, 16);
  for (const s of STATIONS) {
    const rows = read(s.id);
    console.log(`\n${s.id} ${s.name}: ${rows.length} rows, ${rows.filter((r) => r.status !== 200).length} without a 200 answer`);
    for (const r of summarise(rows, s.lines)) {
      console.log(`  L${r.line}  ${clock(r.slot)}  answers ${r.answers}  with trains ${r.withTrains}  min seconds ${r.minSeconds ?? '-'}  vehicles ${r.vehicles}`);
    }
  }
  const { first, goneAt } = allNightSeen(read('notice'));
  if (first === null) return console.log('\nAll-night notice: never seen');
  console.log(`\nAll-night notice: first seen ${clock(first)}, ${goneAt === null ? 'still listed at the last saved change' : `gone at ${clock(goneAt)}`}`);
}

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);

async function main() {
  if (process.argv.includes('--summary')) return printSummary();
  if (process.argv.includes('--once')) return round();
  const from = Date.parse(arg('--from')); const to = Date.parse(arg('--to'));
  if (!(from < to)) { console.error('usage: --from <ISO> --to <ISO> | --once | --summary'); process.exit(1); }
  log(`waiting until ${new Date(from).toISOString()}, recording to ${DIR}/ until ${new Date(to).toISOString()}`);
  // The clock is compared every second, so a sleep or a late wake-up only skips the missed rounds.
  for (let next = from; Date.now() < to;) {
    if (Date.now() < next) { await new Promise((done) => setTimeout(done, 1000)); continue; }
    await round();
    while (next <= Date.now()) next += EVERY_MS;
  }
  log('time is up');
}

await main();
