// One route for Operator Notices of all four networks (#293, ADR-0026). Browsers cannot read most operator sources,
// so this reads them, reduces them to one small JSON and serves every host (Cloudflare, Netlify, LAN, Vite dev).
// No user input reaches an upstream URL. Each operator has its reader in ../status-sources/.
import { STALE_MS } from '../../src/utils/operatorNotices.js';
import { renfe } from '../status-sources/renfe.js';
import { emt } from '../status-sources/emt.js';
import { metrovalenciaFeed, metrovalenciaPage } from '../status-sources/metrovalencia.js';
import { metrobus } from '../status-sources/metrobus.js';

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

// Each source's state is {good: last good read with its time, tried: when a read was last claimed, busy: that read has not
// finished}. It lives in `caches.default` where there is one (Cloudflare isolates share no memory) and always in memory too.
// A read is claimed by writing `tried` before it starts, so other requests serve the last good answer and never await a promise
// that belongs to another request (that fails them all with error 1101 when its request ends early). A request with no
// good answer does not wait for a claim that is still running: it reads for itself, so a cold start gives no visitor No data.
export const createServiceStatus = ({ fetch, now = Date.now, sources = SOURCES, cache = globalThis.caches?.default } = {}) => {
  const memory = new Map();
  const url = (key) => `https://service-status.invalid/${key}`;

  async function save(key, entry) {
    memory.set(key, entry);
    // The entry must outlive STALE_MS, the time its good read may still be served.
    const headers = { 'Cache-Control': `max-age=${2 * STALE_MS / 1000}` };
    try { await cache?.put(url(key), new Response(JSON.stringify(entry), { headers })); } catch { /* memory still has it */ }
  }

  async function source({ key, read, ttlMs = DEFAULT_TTL_MS }, ctx) {
    if (!read) return null;
    const shared = await cache?.match(url(key)).then(r => r?.json()).catch(() => null);
    let e = [{ good: null, tried: -Infinity }, shared, memory.get(key)].filter(Boolean).reduce((a, b) => (b.tried > a.tried ? b : a));
    const usable = (g) => g && now() - g.at <= STALE_MS;
    if (now() - e.tried >= ttlMs || (!usable(e.good) && e.busy && now() - e.tried < TIMEOUT_MS + 1000)) {
      const run = (async () => {
        await save(key, { good: e.good, tried: now(), busy: true });
        let good = e.good;
        let timer;
        try {
          const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS); });
          const out = await Promise.race([read(fetch), limit]);
          good = { at: now(), ...(Array.isArray(out) ? { notices: out } : out) };
        } catch (err) {
          console.warn(`service-status: ${key} read failed: ${err?.message}`); // keep the last good read
        } finally { clearTimeout(timer); }
        e = { good, tried: now(), busy: false };
        await save(key, e);
      })();
      ctx?.waitUntil?.(run);
      await run;
    }
    return usable(e.good) ? e.good : null;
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
    const missing = sources.some((s, i) => s.read && !parts[i]);
    return new Response(JSON.stringify({ networks: Object.fromEntries(entries) }), {
      headers: { ...headers, 'Cache-Control': missing ? 'no-store' : 'public, max-age=60' },
    });
  };
};

export default createServiceStatus({ fetch: (...args) => fetch(...args) });

export const config = { path: '/api/service-status' };
