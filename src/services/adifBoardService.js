// Adif station-board client (ADR-0024): one shared SignalR-JSON WebSocket to the
// station-screen hub, no key. Own client; the protocol is only the framing below.
import { madridOffsetMs } from '../utils/madridTime';

const URL = 'wss://info.adif.es/InfoStation';
const RS = '\x1e';
const REASK_MS = 30_000;
const PING_MS = 15_000;
const BACKOFF_MS = [1000, 3000]; // two quick reconnects, then one try every REASK_MS

let makeSocket = (url) => new WebSocket(url);
export const setAdifSocketFactory = (fn) => { makeSocket = fn; };

const subs = new Map(); // code -> Set<{ onBoard, onStatus }>
const lastBoard = new Map();
let ws = null;
let ready = false;
let retries = 0;
let nextId = 0;
let timers = [];
let retryTimer = null;
let listening = false;
const pending = new Map(); // invocationId -> callback

const norm = (code) => String(code).replace(/^0+/, '');
const hidden = () => typeof document !== 'undefined' && document.hidden;
const status = (code, s) => subs.get(code)?.forEach((x) => x.onStatus?.(s));
const frame = (obj) => JSON.stringify(obj) + RS;
const invoke = (target, arg, then) => {
  const invocationId = String(++nextId);
  if (then) pending.set(invocationId, then);
  ws.send(frame({ type: 1, invocationId, target, arguments: [arg] }));
};
// The hub wants the 5-digit code (PRO-ECM-03216); 3216 joins but never gets a board.
const group = (code) => `PRO-ECM-${code.padStart(5, '0')}`;
const getLast = (code) => invoke('GetLastMessage', group(code));
// Sending both at once got no board, so ask only after the join completes.
const join = (code) => invoke('JoinInfo', group(code), () => getLast(code));

function handle(msg) {
  if (msg.type === 3) { const cb = pending.get(msg.invocationId); pending.delete(msg.invocationId); cb?.(); return; }
  if (msg.type === 7) { ws?.close(); return; }
  if (msg.type === 1 && msg.target === 'ReceiveMessage') {
    let board;
    try { board = JSON.parse(msg.arguments[0]); } catch { return; }
    const code = norm(board?.station_settings?.code ?? '');
    if (!subs.has(code)) return;
    lastBoard.set(code, board);
    retries = 0; // only a board proves the hub works; a bare handshake can still flap
    subs.get(code).forEach((x) => x.onBoard(board));
    status(code, 'live');
    return;
  }
  if (!ready && msg.type === undefined) { // handshake reply `{}`
    ready = true;
    subs.forEach((_, code) => join(code));
    timers = [
      setInterval(() => ws.send(frame({ type: 6 })), PING_MS),
      setInterval(() => subs.forEach((_, code) => getLast(code)), REASK_MS),
    ];
  }
}

function stopTimers() { timers.forEach(clearInterval); timers = []; }

function close() {
  stopTimers();
  clearTimeout(retryTimer);
  pending.clear();
  ready = false;
  const s = ws;
  ws = null;
  if (s) { s.onclose = null; s.onerror = null; s.close(); }
}

function open() {
  if (ws || !subs.size || hidden()) return;
  subs.forEach((_, code) => status(code, 'connecting'));
  const s = makeSocket(URL);
  ws = s;
  s.onopen = () => s.send(frame({ protocol: 'json', version: 1 }));
  s.onmessage = (e) => ws === s && String(e.data).split(RS).filter(Boolean).forEach((part) => {
    try { handle(JSON.parse(part)); } catch { /* skip a malformed frame */ }
  });
  s.onerror = s.onclose = () => {
    if (ws !== s) return;
    close();
    if (retries < BACKOFF_MS.length) retryTimer = setTimeout(open, BACKOFF_MS[retries++]);
    else { subs.forEach((_, code) => status(code, 'error')); retryTimer = setTimeout(open, REASK_MS); } // keep trying, an open board must not freeze; open() skips a hidden page
  };
}

function onVisibility() {
  if (hidden()) close();
  else { retries = 0; open(); }
}

export function subscribeAdifBoard(code, onBoard, onStatus) {
  const key = norm(code);
  const sub = { onBoard, onStatus };
  const isNew = !subs.has(key);
  if (isNew) subs.set(key, new Set());
  subs.get(key).add(sub);
  if (!listening && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    listening = true;
  }
  onStatus?.('connecting');
  if (lastBoard.has(key)) { onBoard(lastBoard.get(key)); onStatus?.('live'); }
  if (!ws || !ready) open();
  else if (isNew) join(key);
  return () => {
    const set = subs.get(key);
    set?.delete(sub);
    if (set?.size) return;
    subs.delete(key);
    lastBoard.delete(key);
    if (!subs.size) resetAdifBoardService();
  };
}

export function resetAdifBoardService() {
  close();
  subs.clear();
  lastBoard.clear();
  retries = 0;
  if (listening) { document.removeEventListener('visibilitychange', onVisibility); listening = false; }
}

/** The Madrid calendar day of a moment, as a day number: the "Tomorrow" line follows the wall clock there, not the device's zone. */
export const madridDay = (ms) => Math.floor((ms + madridOffsetMs(ms)) / 86_400_000);

const lineOf = (product) => /^C0?([1-6])/.exec(product)?.[1];

/** The departures, or with `arrivals` the trains that stop here and did not start here, under their origin (ADR-0032). */
export function adifBoardRows(board, nowMs, arrivals = false) {
  const rows = [];
  const seen = new Map();
  for (const t of board?.trains ?? []) {
    if (t.class_stop === (arrivals ? 'origin' : 'destination')) continue;
    // An arrival takes nothing that belongs to the departure of the same train.
    const scheduledMs = Date.parse(arrivals ? t.arrival_time : t.departure_time);
    const delayMin = (arrivals ? t.delay_in : t.delay_out) || 0;
    if (!(scheduledMs + delayMin * 60_000 >= nowMs)) continue;
    const ids = t.commercial_id ?? [];
    const c = ids.find((x) => lineOf(x.product));
    const main = c ?? ids[0];
    const line = c ? `C${lineOf(c.product)}` : null;
    const end = (arrivals ? t.origins?.[0] : t.destinations?.at(-1))?.code; // the name of the row
    const sector = arrivals ? null : t.sectors?.join('') || null;
    const note = String(t.observation ?? '').replace(/\s+/g, ' ').trim();
    const id = `${main?.numbers?.[0] ?? ''}-${scheduledMs}`;
    const n = seen.get(id) ?? 0; // two rows of one number and time stay apart, in list order
    seen.set(id, n + 1);
    rows.push({
      key: n ? `${id}-${n}` : id,
      day: madridDay(scheduledMs),
      number: main?.numbers?.[0] ?? '',
      numbers: ids.flatMap((x) => x.numbers ?? []), // every joined number, for the search (#473)
      technicalNumber: t.technical_number_planif ?? null, // a road replacement has its own commercial number (84041) but the train's technical one (24041)
      product: line ?? main?.product ?? '',
      company: t.company,
      line,
      destination: board.stations?.[end]?.name?.[0] ?? end ?? '',
      shortName: board.stations?.[end]?.name?.at(-1) ?? null, // Adif lists its own spellings from the longest to the shortest ("Madrid Chamartín Cl.C.")
      scheduledMs,
      delayMin,
      platform: (arrivals ? t.platform_in : t.platform) || null,
      sector, // the part of the platform where the train stops ("D")
      status: t.status,
      note: (arrivals ? /^SECTOR \w+$/i.test(note) : note.toUpperCase() === `SECTOR ${sector}`) ? null : note || null, // the Service Note, in Adif's words, unless it only names the sector
      // A train that starts here is `running` even tomorrow, so origin needs a delay or `announced` (the station is handling it) as proof.
      isLive: t.status === 'running' && (t.class_stop !== 'origin' || delayMin !== 0 || t.announced === true),
    });
  }
  return rows.sort((a, b) => a.scheduledMs - b.scheduledMs);
}
