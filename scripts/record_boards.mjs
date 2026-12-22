// Board recorder (#286, ADR-0025 decision 8): one Adif connection (Nord 65000 and Sorolla 03216 joined on it, like one open board) plus
// Renfe's trip_updates and trip_updates_LD once a minute, appended to recordings/boards/<start date>.jsonl (git-ignored).
//   node scripts/record_boards.mjs --hours 24        record (or --minutes 3 for a smoke run); Ctrl-C stops cleanly
//   node scripts/record_boards.mjs --summary [file...]   print the facts of a recording (default: every file of the folder)
// Identity: Node's own default client name, no browser User-Agent. A refusal (401/403/429, a decoy page before any good answer, or no Adif board 5 min after the first
// error) stops the run. 5 min without any board: the Adif client is reset and subscribed again (a dead socket after sleep or a network change). A write error ends the run (exit 4).
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { createBoardTracker, createFeedTracker, gapBefore, GAP_MS, summarize, watchdogDue, refusalDue } from './boardRecorderCore.mjs';

// The app's own Adif client is loaded through Vite, as check_board does (its imports are extensionless).
const DIR = 'recordings/boards';
const STATIONS = { 65000: 'Nord', '03216': 'Sorolla' };
const FEEDS = { CI: 'https://gtfsrt.renfe.com/trip_updates.json', LD: 'https://gtfsrt.renfe.com/trip_updates_LD.json' };
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };

if (process.argv.includes('--summary')) {
  const files = process.argv.slice(process.argv.indexOf('--summary') + 1).filter((a) => !a.startsWith('--'));
  const list = files.length ? files : fs.readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort().map((f) => path.join(DIR, f));
  const rows = list.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }));
  const s = summarize(rows);
  const iso = (ms) => new Date(ms).toISOString();
  console.log(`Files: ${list.join(', ')}  runs: ${s.runs}`);
  console.log('Boards received:', s.boards, ' empty (no list):', s.empty, ' distinct trains:', s.trains, ' already on the first board of a run:', s.atStart);
  console.log('Unanswered time per station (min):', Object.fromEntries(Object.entries(s.gaps).map(([k, v]) => [k, Math.round(v / 60000)])));
  console.log(`\nVanished before departure (${s.vanished.length}; ${s.cameBack} more vanished and came back on the same station; ${s.unknownGone} left after a gap, reason unknown):`);
  s.vanished.forEach((v) => console.log(`  ${v.st} ${v.key} status ${v.status} last seen ${iso(v.last)} lead ${v.leadMin} min`));
  console.log(`\nCANCELED / skipped-stop entities (${s.cancelled.length}):`);
  const end = (e) => (e.end === 'cleared' ? `cleared, last held ${iso(e.last)}` : e.end === 'stop' ? `still set at the clean stop (${iso(e.endT)})` : 'end unknown (crash, no cancel_end)');
  s.cancelled.forEach((c) => {
    console.log(`  ${c.feed} ${c.kind} ${c.tripId} first ${iso(c.first)}  on Adif list: ${c.onAdif}`);
    c.episodes.forEach((e, i) => console.log(`    episode ${i + 1}: from ${iso(e.first)}${e.atStart ? ' (already there at the start of the run)' : ''}, ${end(e)}`));
    if (c.parts) console.log(`    other parts of the number (${c.partsChanged ?? 0} changes): ${JSON.stringify(c.parts)}`);
    c.adif.forEach((a) => console.log(`    Adif ${a.st} departs ${a.dep}, seen ${iso(a.seenT)}, ${a.left ? `left the list ${iso(a.left.t)} (${a.left.reason})` : 'still on the list at the end'}`));
  });
  console.log('\nAdif status values per company:', JSON.stringify(s.status), '\nAdif observation values per company:', JSON.stringify(s.observation), '\nFields that changed:', s.changedFields);
  console.log('\nRenfe feeds:', s.feeds, '\nAdif bytes:', s.bytes);
  process.exit(0);
}

const ms = (Number(arg('--hours')) || 0) * 3600000 + (Number(arg('--minutes')) || 0) * 60000;
if (!ms) { console.error('Usage: record_boards.mjs --hours <n> | --minutes <n>  or  --summary [file...]'); process.exit(2); }

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { subscribeAdifBoard, resetAdifBoardService, setAdifSocketFactory } = await server.ssrLoadModule('/src/services/adifBoardService.js');
fs.mkdirSync(DIR, { recursive: true });
const file = path.join(DIR, `${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })}.jsonl`);
let writeFailed = false;
const write = (rows) => {
  if (!rows.length || writeFailed) return;
  try { fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); } // sync append: a crash loses nothing
  catch (e) { writeFailed = true; console.error(`${new Date().toISOString()} cannot write ${file}: ${e.message}`); finish(`write error: ${e.message}`, 4); } // finish skips its own writes now: no loop
};
const log = (...a) => console.log(new Date().toISOString(), ...a);

// Wire bytes: Node's WebSocket hides its socket, so watch the TLS socket opened to Adif (its bytesRead counts what came over the wire, compressed).
let adifTls = null;
const realConnect = tls.connect;
tls.connect = (...a) => { const s = realConnect(...a); if (/adif\.es/.test(JSON.stringify([a[0]?.servername, a[0]?.host]))) adifTls = s; return s; };

let conn = 0;
let connAt = 0;
let textBytes = 0;
let everBoard = false;
let stopping = false;
setAdifSocketFactory((url) => {
  const s = new WebSocket(url);
  const id = ++conn; connAt = Date.now(); textBytes = 0; // the listeners keep their own number: a reset opens the next socket before the old one's close event
  s.addEventListener('open', () => { write([{ k: 'conn', t: Date.now(), ev: 'open', conn: id }]); log('adif open'); });
  s.addEventListener('message', (e) => { textBytes += Buffer.byteLength(String(e.data)); });
  s.addEventListener('close', (e) => { write([{ k: 'conn', t: Date.now(), ev: 'close', conn: id, code: e.code }]); log('adif close', e.code); });
  return s;
});

const start = Date.now();
write([{ k: 'start', t: start, node: process.version, hours: ms / 3600000 }]);
log(`recording to ${file} for ${Math.round(ms / 60000)} min`);

const boards = createBoardTracker();
const feeds = createFeedTracker();
const lastAt = {};
let lastStatus = '';
let lastBoardAt = start;
let lastResetAt = start;
let firstErrorAt = null;
let oddBoard = false;
function subscribeAll() {
  for (const code of Object.keys(STATIONS)) {
    const st = String(Number(code)); // the board's own code, without the zero
    lastAt[st] ??= start;
    subscribeAdifBoard(code, (board) => {
      const now = Date.now();
      const gap = gapBefore(lastAt[st], now);
      if (gap) { write([{ k: 'gap', st, ...gap }]); log(`${STATIONS[code]} unanswered for ${Math.round(gap.ms / 1000)} s`); }
      lastAt[st] = lastBoardAt = now;
      everBoard = true;
      firstErrorAt = null; // a board came: it was a short outage, not a refusal
      try {
        const rows = boards.onBoard(st, board, now);
        if (rows[0].k === 'board') Object.assign(rows[0], { conn, connAt, wire: adifTls?.bytesRead ?? null, text: textBytes });
        write(rows);
      } catch (e) { // the app's client swallows a callback's error: a board of an unknown shape must show in the file (raw once)
        write([{ k: 'error', t: now, st, msg: String(e), ...(!oddBoard && { raw: board }) }]);
        log(`${STATIONS[code]} board not readable: ${e.message}`);
        oddBoard = true;
      }
    }, (s) => {
      if (s === 'error' && !everBoard) firstErrorAt ??= Date.now();
      if (s === lastStatus) return;
      lastStatus = s;
      write([{ k: 'status', t: Date.now(), s }]);
      log('adif', s);
    });
  }
}
subscribeAll();

// Every 10 s: no board 5 min after the first error, or after a silent start = refusal; no board at all for 5 min = reconnect (the factory set above survives the reset).
const watchTimer = setInterval(() => {
  const now = Date.now();
  if (refusalDue(firstErrorAt ?? (everBoard ? null : start), now)) finish('Adif sent no board for 5 minutes (refused, closed or silent). Not working around it.', 3);
  else if (watchdogDue(lastBoardAt, lastResetAt, now)) {
    write([{ k: 'watchdog', t: now, silentMs: now - lastBoardAt }]);
    log(`no Adif board for ${Math.round((now - lastBoardAt) / 1000)} s: reset and subscribe again`);
    resetAdifBoardService();
    lastResetAt = now; lastStatus = '';
    subscribeAll();
  }
}, 10000);

async function poll() {
  for (const [feed, url] of Object.entries(FEEDS)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if ([401, 403, 429].includes(res.status)) return finish(`Renfe ${feed} refused the client: HTTP ${res.status}. Not working around it.`, 3);
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* decoy or error page */ }
      if (res.ok && !json && !goodFeed[feed]) return finish(`Renfe ${feed} answered with a page that is not JSON (decoy?). Not working around it.`, 3);
      if (res.ok && json) goodFeed[feed] = true;
      write(feeds.onFeed(feed, res.ok ? json : null, Date.now(), Buffer.byteLength(text)));
      if (!res.ok) log(`Renfe ${feed} HTTP ${res.status}`);
    } catch (e) {
      write(feeds.onFeed(feed, null, Date.now(), 0));
      log(`Renfe ${feed} failed: ${e.message}`);
    }
  }
}
const goodFeed = {}; // per feed: after its first good answer a 5xx, a timeout or a non-JSON page is only a failed poll
const pollTimer = setInterval(poll, 60000);
poll();
const endTimer = setTimeout(() => finish('duration reached', 0), ms);

function finish(reason, code) {
  if (stopping) return;
  stopping = true;
  try {
    clearInterval(pollTimer); clearInterval(watchTimer); clearTimeout(endTimer);
    resetAdifBoardService();
    server.close();
    const now = Date.now();
    for (const [st, at] of Object.entries(lastAt)) if (now - at > GAP_MS) write([{ k: 'gap', st, from: at, to: now, ms: now - at, open: true }]);
    write([...feeds.close(now), { k: 'stop', t: now, reason }]);
  } catch (e) { console.error(`error while stopping: ${e.message}`); }
  log(`stop: ${reason}`);
  process.exit(writeFailed ? 4 : code);
}
process.on('SIGINT', () => finish('Ctrl-C', 0));
process.on('SIGTERM', () => finish('SIGTERM', 0));
process.on('SIGHUP', () => finish('SIGHUP', 0));
process.on('unhandledRejection', (e) => finish(`unhandled rejection: ${e?.stack ?? e}`, 5));
process.on('uncaughtException', (e) => finish(`uncaught exception: ${e?.stack ?? e}`, 5));
