// One route for Operator Notices of all four networks (#293, ADR-0026). Browsers cannot read most operator sources,
// so this reads them, reduces them to one small JSON and serves every host (Cloudflare, Netlify, LAN, Vite dev).
// No user input reaches an upstream URL. #294-#296 add their source to SOURCES.
import { RENFE_USER_AGENT } from './renfe-proxy.js';

const TIMEOUT_MS = 8000;
const STALE_MS = 60 * 60 * 1000;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const TITLE_MAX = 90;
const RENFE_LINK = /(?<![@\w.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*renfe\.com(?![\w-]|\.\w)(?:\/[^\s<>"']*)?/i;

const iso = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/\r\n?/g, '\n').trim();

// "Línea C6." / "#Línia C3." at the start of a text. The app strips the same label (operatorNotices.js splitText).
const LABEL = /^\s*#?(?:l[ií]nea|l[ií]nia|line)s?\s+[\w-]+(?:\s*(?:,|y|i|and|e)\s*[\w-]+)*\.\s*/i;

// The first sentence after the line label, cut at a word (or at TITLE_MAX when it has no space) when it runs past TITLE_MAX.
function titleOf(text) {
  const first = text.replace(LABEL, '').split(/(?<=[.!?])\s/)[0].split('\n')[0];
  if (first.length <= TITLE_MAX) return first;
  const space = first.lastIndexOf(' ', TITLE_MAX);
  return first.slice(0, space > 0 ? space : TITLE_MAX).replace(/[\s,;:.]+$/, '') + '…';
}

function renfeLink(text) {
  const raw = RENFE_LINK.exec(text)?.[0].replace(/[.,;:)!?]+$/, '');
  if (!raw) return null;
  try {
    const url = new URL('https://' + raw.replace(/^https?:\/\//i, ''));
    return url.hostname === 'renfe.com' || url.hostname.endsWith('.renfe.com') ? url.href : null;
  } catch {
    return null;
  }
}

/** Valencia's notices from Renfe's GTFS-RT alerts. Throws when the answer is not the expected structure. */
export function parseRenfeAlerts(feed) {
  if (!Array.isArray(feed?.entity)) throw new Error('not a GTFS-RT feed');
  return feed.entity.flatMap(({ id, alert }) => {
    const routes = (alert?.informedEntity ?? []).map(e => e.routeId).filter(r => typeof r === 'string' && r.startsWith('40'));
    if (!routes.length) return [];
    // Renfe labels both texts `es`: the first is Spanish, the second Valencian.
    const [es, ca] = (alert.descriptionText?.translation ?? []).map(t => plain(String(t.text ?? '')));
    const texts = {};
    if (es) texts.es = { title: titleOf(es), body: es };
    if (ca) texts.ca = { title: titleOf(ca), body: ca };
    const period = alert.activePeriod?.[0];
    return [{
      id: String(id),
      kind: null,
      lines: [...new Set(routes.map(r => /C\d+$/.exec(r)?.[0]).filter(Boolean))],
      start: iso(period?.start),
      end: iso(period?.end),
      texts,
      link: renfeLink(es ?? ''),
    }];
  });
}

export const SOURCES = [
  { key: 'metrovalencia' },
  { key: 'emt' },
  { key: 'metrobus' },
  {
    key: 'renfe',
    ttlMs: 2 * 60 * 1000,
    read: async (fetch) => {
      const res = await fetch('https://gtfsrt.renfe.com/alerts.json', {
        headers: { 'User-Agent': RENFE_USER_AGENT, 'Accept': 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Renfe ${res.status}`);
      return parseRenfeAlerts(JSON.parse(await res.text()));
    },
  },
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

  async function network({ key, read, ttlMs = DEFAULT_TTL_MS }, ctx) {
    if (!read) return NO_DATA;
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
          good = { at: now(), notices: await Promise.race([read(fetch), limit]) };
        } catch (err) {
          console.warn(`service-status: ${key} read failed: ${err?.message}`); // keep the last good read
        } finally { clearTimeout(timer); }
        e = { good, tried: now(), busy: false };
        await save(key, e);
      })();
      ctx?.waitUntil?.(run);
      await run;
    }
    return usable(e.good) ? { checkedAt: new Date(e.good.at).toISOString(), notices: e.good.notices } : NO_DATA;
  }

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    const entries = await Promise.all(sources.map(async s => [s.key, await network(s, ctx).catch(() => NO_DATA)]));
    const missing = sources.some((s, i) => s.read && !entries[i][1].notices);
    return new Response(JSON.stringify({ networks: Object.fromEntries(entries) }), {
      headers: { ...headers, 'Cache-Control': missing ? 'no-store' : 'public, max-age=60' },
    });
  };
};

export default createServiceStatus({ fetch: (...args) => fetch(...args) });

export const config = { path: '/api/service-status' };
