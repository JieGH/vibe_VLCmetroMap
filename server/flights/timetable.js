// The airport's Timetable (#467, ADR-0032 decision 9): Aena's long list of one direction, passed through unread, for Cloudflare, the LAN
// server and Vite dev. Reading it here took more processor time than a request has; the page does it (src/utils/flightTimetable.js).
import { createClaimedReader } from '../claimedRead.js';
import { askAena } from './flights.js';

const TTL_MS = 60 * 60_000; // also how long a failed read waits before the next try
const STALE_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 10_000; // the long list is about 2.2 MB
const TYPES = { departures: 'S', arrivals: 'L' };
const NO_DATA = '{"checkedAt":null,"flights":null}';

// A list of flights, complete to its end. Only the first 2 KB and the last bytes are decoded.
const isWholeList = (bytes) => {
  const ends = (from, to) => new TextDecoder().decode(bytes.subarray(from, to)).replace(/\s/g, '');
  const head = ends(0, 2048);
  return head.startsWith('[{') && head.includes('"numVuelo"') && ends(-64).endsWith('}]');
};

export const createTimetable = ({ fetch, now = Date.now, cache = globalThis.caches?.default } = {}) => {
  const claimed = createClaimedReader({ name: 'flight-timetable', now, cache, staleMs: STALE_MS, timeoutMs: TIMEOUT_MS, single: true });

  // The list is an entry of its own, with its time, so that the claim stays small: parsing 2.2 MB of it per request is what we avoid.
  const memory = new Map();
  const listUrl = (direction) => `https://flight-timetable.invalid/${direction}/list`;
  const keep = async (direction, bytes, at) => {
    const entry = () => new Response(bytes, { headers: { 'Cache-Control': `max-age=${STALE_MS / 1000}`, 'X-Checked-At': at } });
    memory.set(direction, entry);
    try { await cache?.put(listUrl(direction), entry()); } catch { /* memory still has it */ }
  };
  const kept = async (direction) => (await cache?.match(listUrl(direction)).catch(() => null)) ?? memory.get(direction)?.();

  const run = (direction) => async () => {
    const at = new Date(now()).toISOString();
    const res = await askAena(fetch, TYPES[direction], now()); // without dosDias=si Aena sends 14 days
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!isWholeList(bytes)) throw new Error('not a whole list');
    await keep(direction, bytes, at);
    return {};
  };

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    if (process.env.FLIGHT_BOARD_OFF === '1') return new Response('{"off":true}', { headers });
    const direction = new URL(req.url).searchParams.get('direction');
    if (!Object.hasOwn(TYPES, direction)) return new Response('{"error":"direction must be departures or arrivals"}', { status: 400, headers });
    const good = await claimed({ key: direction, ttlMs: TTL_MS, run: run(direction) }, ctx).catch(() => null);
    // shortcut: the claim and the list are two cache entries, so an evicted list means "no data" for up to an hour; store them as one if that shows up
    const list = good && await kept(direction);
    const at = list?.headers.get('X-Checked-At');
    if (!at || now() - Date.parse(at) > STALE_MS) return new Response(NO_DATA, { headers });
    return new Response(list.body, { headers: { ...headers, 'X-Checked-At': at, 'Access-Control-Expose-Headers': 'X-Checked-At' } });
  };
};

export default createTimetable({ fetch: (...args) => fetch(...args) });
