// Board recorder (#286, ADR-0025 decision 8): one Adif connection (Nord 65000 and Sorolla 03216 joined on it, like one open board) plus
// Renfe's trip_updates and trip_updates_LD once a minute, appended to recordings/boards/<start date>.jsonl (git-ignored).
//   node scripts/record_boards.mjs --hours 24        record (or --minutes 3 for a smoke run); Ctrl-C stops cleanly
//   node scripts/record_boards.mjs --summary [file...]   print the facts of a recording (default: every file of the folder)
// Identity: Node's own default client name, no browser User-Agent. A refusal (403/429, decoy page, closed handshake) stops the run.
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { createBoardTracker, createFeedTracker, gapBefore, GAP_MS, summarize } from './boardRecorderCore.mjs';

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
  console.log('Boards received:', s.boards, ' empty (no list):', s.empty, ' distinct trains:', s.trains);
  console.log('Unanswered time per station (min):', Object.fromEntries(Object.entries(s.gaps).map(([k, v]) => [k, Math.round(v / 60000)])));
  console.log(`\nVanished before departure (${s.vanished.length}):`);
  s.vanished.forEach((v) => console.log(`  ${v.st} ${v.key} status ${v.status} last seen ${iso(v.last)} lead ${v.leadMin} min`));
  console.log(`\nCANCELED / skipped-stop entities (${s.cancelled.length}):`);
  s.cancelled.forEach((c) => console.log(`  ${c.feed} ${c.kind} ${c.tripId} first ${iso(c.first)} last ${iso(c.last)} number on Adif list: ${c.onAdif}`));
  console.log('\nAdif status values:', s.status, '\nAdif observation values:', s.observation, '\nFields that changed:', s.changedFields);
  console.log('\nRenfe feeds:', s.feeds, '\nAdif bytes:', s.bytes);
  process.exit(0);
}

const ms = (Number(arg('--hours')) || 0) * 3600000 + (Number(arg('--minutes')) || 0) * 60000;
if (!ms) { console.error('Usage: record_boards.mjs --hours <n> | --minutes <n>  or  --summary [file...]'); process.exit(2); }

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { subscribeAdifBoard, resetAdifBoardService, setAdifSocketFactory } = await server.ssrLoadModule('/src/services/adifBoardService.js');
fs.mkdirSync(DIR, { recursive: true });
const file = path.join(DIR, `${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })}.jsonl`);
const write = (rows) => rows.length && fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); // sync append: a crash loses nothing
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
  conn++; connAt = Date.now(); textBytes = 0;
  s.addEventListener('open', () => { write([{ k: 'conn', t: Date.now(), ev: 'open', conn }]); log('adif open'); });
  s.addEventListener('message', (e) => { textBytes += Buffer.byteLength(String(e.data)); });
  s.addEventListener('close', (e) => { write([{ k: 'conn', t: Date.now(), ev: 'close', conn, code: e.code }]); log('adif close', e.code); });
  return s;
});

const start = Date.now();
write([{ k: 'start', t: start, node: process.version, hours: ms / 3600000 }]);
log(`recording to ${file} for ${Math.round(ms / 60000)} min`);

const boards = createBoardTracker();
const feeds = createFeedTracker();
const lastAt = {};
let lastStatus = '';
for (const code of Object.keys(STATIONS)) {
  const st = String(Number(code)); // the board's own code, without the zero
  lastAt[st] = start;
  subscribeAdifBoard(code, (board) => {
    const now = Date.now();
    const gap = gapBefore(lastAt[st], now);
    if (gap) { write([{ k: 'gap', st, ...gap }]); log(`${STATIONS[code]} unanswered for ${Math.round(gap.ms / 1000)} s`); }
    lastAt[st] = now;
    everBoard = true;
    const rows = boards.onBoard(st, board, now);
    if (rows[0].k === 'board') Object.assign(rows[0], { conn, connAt, wire: adifTls?.bytesRead ?? null, text: textBytes });
    write(rows);
  }, (s) => {
    if (s === lastStatus) return;
    lastStatus = s;
    write([{ k: 'status', t: Date.now(), s }]);
    log('adif', s);
    if (s === 'error' && !everBoard) finish('Adif did not answer the handshake three times in a row (refused or closed). Not working around it.', 3);
  });
}

async function poll() {
  for (const [feed, url] of Object.entries(FEEDS)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if ([401, 403, 429].includes(res.status)) return finish(`Renfe ${feed} refused the client: HTTP ${res.status}. Not working around it.`, 3);
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* decoy or error page */ }
      if (res.ok && !json && !pollsDone) return finish(`Renfe ${feed} answered with a page that is not JSON (decoy?). Not working around it.`, 3);
      write(feeds.onFeed(feed, res.ok ? json : null, Date.now(), Buffer.byteLength(text)));
      if (!res.ok) log(`Renfe ${feed} HTTP ${res.status}`);
    } catch (e) {
      write(feeds.onFeed(feed, null, Date.now(), 0));
      log(`Renfe ${feed} failed: ${e.message}`);
    }
  }
  pollsDone++;
}
let pollsDone = 0;
const pollTimer = setInterval(poll, 60000);
poll();
const endTimer = setTimeout(() => finish('duration reached', 0), ms);

function finish(reason, code) {
  if (stopping) return;
  stopping = true;
  clearInterval(pollTimer); clearTimeout(endTimer);
  resetAdifBoardService();
  server.close();
  const now = Date.now();
  for (const [st, at] of Object.entries(lastAt)) if (now - at > GAP_MS) write([{ k: 'gap', st, from: at, to: now, ms: now - at, open: true }]);
  write([...feeds.close(now), { k: 'stop', t: now, reason }]);
  log(`stop: ${reason}`);
  process.exit(code);
}
process.on('SIGINT', () => finish('Ctrl-C', 0));
process.on('SIGTERM', () => finish('SIGTERM', 0));
