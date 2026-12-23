// One route for the Flight Board (#303, ADR-0027): Aena's departures and arrivals for VLC as one small JSON, for Cloudflare,
// the LAN server and Vite dev. Netlify does not serve it (owner, 2026-12-23). No user input reaches Aena's address.
import { createClaimedReader } from '../claimedRead.js';
import { readBoard } from './aenaBoard.js';
import { onBoard } from '../../src/utils/flightBoard.js';

const BOARD_TTL_MS = 30_000;
const STALE_MS = 10 * 60_000;
const TIMEOUT_MS = 8000;
const BOARDS = [['S', 'departures'], ['L', 'arrivals']];
const NO_DATA = { checkedAt: null, flights: null };

// A board is `stale` when its last good read is older than one read interval plus a margin: the read that was due failed.
const STALE_MARK_MS = BOARD_TTL_MS + 5000;

export const createFlights = ({ fetch, now = Date.now, cache = globalThis.caches?.default } = {}) => {
  const claimed = createClaimedReader({ name: 'flights', now, cache, staleMs: STALE_MS, timeoutMs: TIMEOUT_MS });

  // The address is unique each time because Aena's cache serves the plain one up to 9 minutes old. No User-Agent: Aena answers without.
  const run = (type) => async () => {
    const res = await fetch(`https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}&dosDias=si&t=${now()}`);
    if (!res.ok) throw new Error(`Aena answered ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('not a list');
    const flights = readBoard(rows, type, now());
    if (!flights.length) throw new Error('no readable row'); // two days of VLC are never empty
    return { flights, modified: Date.parse(res.headers.get('Last-Modified')) || null };
  };
  // Aena's cache servers take turns, so an older answer can arrive after a newer one.
  const accept = (old, next) => !(old.modified && next.modified && next.modified < old.modified);

  const board = (good) => (good
    ? { checkedAt: new Date(good.at).toISOString(), stale: now() - good.at > STALE_MARK_MS, flights: onBoard(good.flights, now()).map(({ icao: _icao, ...f }) => f) } // icao stays inside the server, for matching aircraft (#306)
    : NO_DATA);

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    if (process.env.FLIGHT_BOARD_OFF === '1') return new Response('{"off":true}', { headers: { ...headers, 'Cache-Control': 'public, max-age=15' } });
    const goods = await Promise.all(BOARDS.map(([type]) => claimed({ key: `board-${type}`, ttlMs: BOARD_TTL_MS, run: run(type), accept }, ctx).catch(() => null)));
    return new Response(JSON.stringify(Object.fromEntries(BOARDS.map(([, name], i) => [name, board(goods[i])]))), {
      headers: { ...headers, 'Cache-Control': goods.every(Boolean) ? 'public, max-age=15' : 'no-store' },
    });
  };
};

export default createFlights({ fetch: (...args) => fetch(...args) });
