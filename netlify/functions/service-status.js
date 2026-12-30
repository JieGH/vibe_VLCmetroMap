// One route for Operator Notices of all five networks (#293, ADR-0026). Browsers cannot read most operator sources,
// so this reads them, reduces them to one small JSON and serves every host (Cloudflare, Netlify, LAN, Vite dev).
// No user input reaches an upstream URL. Each operator has its reader in ../status-sources/.
import { STALE_MS, fullText, seriousness } from '../../src/utils/operatorNotices.js';
import { renfe } from '../status-sources/renfe.js';
import { emt } from '../status-sources/emt.js';
import { metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage } from '../status-sources/metrovalencia.js';
import { airportNotices, airportFlights } from '../status-sources/airport.js';
import { metrobus } from '../status-sources/metrobus.js';
import { createClaimedReader } from '../../server/claimedRead.js';

const TIMEOUT_MS = 8000;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
// A source is { key, network (default: key), ttlMs, read(fetch) }. `read` gives the notices, or { notices, updatedAt, partial }: the operator's
// own date, and whether some of its notices could not be read. It throws when none can. Several sources of one network are read apart and answered together.
export const SOURCES = [
  metrovalenciaFeed,
  metrovalenciaAlerts,
  metrovalenciaPage,
  emt,
  metrobus,
  renfe,
  airportNotices,
  airportFlights,
];

const NO_DATA = { checkedAt: null, notices: null };

// How the sources are read and kept is in ../../server/claimedRead.js, shared with /api/flights.
export const createServiceStatus = ({ fetch, now = Date.now, sources = SOURCES, cache = globalThis.caches?.default } = {}) => {
  const claimed = createClaimedReader({ name: 'service-status', now, cache, staleMs: STALE_MS, timeoutMs: TIMEOUT_MS });

  async function source({ key, read, ttlMs = DEFAULT_TTL_MS }, ctx) {
    if (!read) return null;
    return claimed({ key, ttlMs, run: async () => { const out = await read(fetch); return Array.isArray(out) ? { notices: out } : out; } }, ctx);
  }

  // One text is one notice (ADR-0033 decision 8), with the lines joined and the more serious kind: FGV sends an incident once per line, and the
  // home page lists it again. The text is Spanish's, else the first: an entry with a Valencian text only is no repeat of one that only has Spanish
  // (EMT keeps unpaired sections of the two languages apart). Other dates, another notice.
  const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
  function withoutRepeats(notices) {
    const byText = new Map();
    for (const n of notices) {
      const [lang, t] = n.texts?.es ? ['es', n.texts.es] : Object.entries(n.texts ?? {})[0] ?? [];
      const key = t ? JSON.stringify([lang, flat(fullText(t)), n.start, n.end]) : n;
      const first = byText.get(key);
      if (!first) { byText.set(key, n); continue; }
      const lines = [...new Set([...first.lines ?? [], ...n.lines ?? []])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      // The more serious one gives the kind, and its texts win, so a disruption said in one language only is not lost.
      const [less, more] = seriousness(n) > seriousness(first) ? [first, n] : [n, first];
      const stops = [...new Set([...first.stops ?? [], ...n.stops ?? []])];
      byText.set(key, { ...first, lines, ...(stops.length && { stops }), kind: more.kind, texts: { ...less.texts, ...more.texts } });
    }
    return [...byText.values()];
  }

  // The time is that of the oldest part. `partial`: a part could not be read, so an empty list does not mean Normal.
  function together(parts) {
    const good = parts.filter(Boolean);
    if (!good.length) return NO_DATA;
    const updatedAt = good.find(g => g.updatedAt)?.updatedAt;
    return {
      checkedAt: new Date(Math.min(...good.map(g => g.at))).toISOString(),
      notices: withoutRepeats(good.flatMap(g => g.notices)),
      ...(updatedAt && { updatedAt }),
      ...((good.length < parts.length || good.some(g => g.partial)) && { partial: true }),
    };
  }

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    // The off switch of the Flight Board (/api/flights) rides on this answer, which the app already asks for. It is also the owner's switch for
    // Aena's data (ADR-0027 decision 19): the airport sources are not read and the answer has no `airport` network.
    const off = process.env.FLIGHT_BOARD_OFF === '1';
    const active = off ? sources.filter(s => s.network !== 'airport') : sources;
    const parts = await Promise.all(active.map(s => source(s, ctx).catch(() => null)));
    const names = [...new Set(active.map(s => s.network ?? s.key))];
    const entries = names.map(name => [name, together(parts.filter((_, i) => (active[i].network ?? active[i].key) === name))]);
    const missing = active.some((s, i) => s.read && !parts[i]);
    return new Response(JSON.stringify({ networks: Object.fromEntries(entries), ...(off && { flightBoard: false }) }), {
      headers: { ...headers, 'Cache-Control': missing ? 'no-store' : 'public, max-age=60' },
    });
  };
};

export default createServiceStatus({ fetch: (...args) => fetch(...args) });

export const config = { path: '/api/service-status' };
