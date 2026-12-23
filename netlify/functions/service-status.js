// One route for Operator Notices of all four networks (#293, ADR-0026). Browsers cannot read most operator sources,
// so this reads them, reduces them to one small JSON and serves every host (Cloudflare, Netlify, LAN, Vite dev).
// No user input reaches an upstream URL. Each operator has its reader in ../status-sources/.
import { STALE_MS } from '../../src/utils/operatorNotices.js';
import { renfe } from '../status-sources/renfe.js';
import { emt } from '../status-sources/emt.js';
import { metrovalenciaFeed, metrovalenciaPage } from '../status-sources/metrovalencia.js';
import { metrobus } from '../status-sources/metrobus.js';
import { createClaimedReader } from '../../server/claimedRead.js';

const TIMEOUT_MS = 8000;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
// A source is { key, network (default: key), ttlMs, read(fetch) }. `read` gives the notices, or { notices, updatedAt, partial }: the operator's
// own date, and whether some of its notices could not be read. It throws when none can. Several sources of one network are read apart and answered together.
export const SOURCES = [
  metrovalenciaFeed,
  metrovalenciaPage,
  emt,
  metrobus,
  renfe,
];

const NO_DATA = { checkedAt: null, notices: null };

// How the sources are read and kept is in ../../server/claimedRead.js, shared with /api/flights.
export const createServiceStatus = ({ fetch, now = Date.now, sources = SOURCES, cache = globalThis.caches?.default } = {}) => {
  const claimed = createClaimedReader({ name: 'service-status', now, cache, staleMs: STALE_MS, timeoutMs: TIMEOUT_MS });

  async function source({ key, read, ttlMs = DEFAULT_TTL_MS }, ctx) {
    if (!read) return null;
    return claimed({ key, ttlMs, run: async () => { const out = await read(fetch); return Array.isArray(out) ? { notices: out } : out; } }, ctx);
  }

  // The time is that of the oldest part. `partial`: a part could not be read, so an empty list does not mean Normal.
  function together(parts) {
    const good = parts.filter(Boolean);
    if (!good.length) return NO_DATA;
    const updatedAt = good.find(g => g.updatedAt)?.updatedAt;
    return {
      checkedAt: new Date(Math.min(...good.map(g => g.at))).toISOString(),
      notices: good.flatMap(g => g.notices),
      ...(updatedAt && { updatedAt }),
      ...((good.length < parts.length || good.some(g => g.partial)) && { partial: true }),
    };
  }

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    const parts = await Promise.all(sources.map(s => source(s, ctx).catch(() => null)));
    const names = [...new Set(sources.map(s => s.network ?? s.key))];
    const entries = names.map(name => [name, together(parts.filter((_, i) => (sources[i].network ?? sources[i].key) === name))]);
    // The off switch of the Flight Board (/api/flights) rides on this answer, which the app already asks for.
    const missing = sources.some((s, i) => s.read && !parts[i]);
    return new Response(JSON.stringify({ networks: Object.fromEntries(entries), ...(process.env.FLIGHT_BOARD_OFF === '1' && { flightBoard: false }) }), {
      headers: { ...headers, 'Cache-Control': missing ? 'no-store' : 'public, max-age=60' },
    });
  };
};

export default createServiceStatus({ fetch: (...args) => fetch(...args) });

export const config = { path: '/api/service-status' };
