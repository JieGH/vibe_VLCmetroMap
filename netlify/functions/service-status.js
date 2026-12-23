// One route for Operator Notices of all four networks (#293, ADR-0026). Browsers cannot read most operator sources,
// so this reads them, reduces them to one small JSON and serves every host (Cloudflare, Netlify, LAN, Vite dev).
// No user input reaches an upstream URL. #294-#296 add their source to SOURCES.
import { RENFE_USER_AGENT } from './renfe-proxy.js';

const TIMEOUT_MS = 8000;
const STALE_MS = 60 * 60 * 1000;
const TITLE_MAX = 90;
const RENFE_LINK = /(?<![@\w.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*renfe\.com(?![\w-]|\.\w)(?:\/[^\s<>"']*)?/i;

const iso = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/\r\n?/g, '\n').trim();

// The first sentence, cut at a word when it runs past TITLE_MAX.
function titleOf(text) {
  const first = text.split(/(?<=[.!?])\s/)[0].split('\n')[0];
  if (first.length <= TITLE_MAX) return first;
  return first.slice(0, first.lastIndexOf(' ', TITLE_MAX)).replace(/[\s,;:.]+$/, '') + '…';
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
      lines: [...new Set(routes.map(r => /[A-Za-z]+\d+$/.exec(r)?.[0]).filter(Boolean))],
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

export const createServiceStatus = ({ fetch, now = Date.now, sources = SOURCES } = {}) => {
  // Per source: the last good read, when a read last ended (a failure waits a full ttl too), and the read in flight.
  // Memory is per isolate on Cloudflare; #292 measures whether that is enough.
  const state = new Map(sources.map(s => [s.key, { good: null, tried: -Infinity, inflight: null }]));

  async function network({ key, read, ttlMs }) {
    if (!read) return NO_DATA;
    const s = state.get(key);
    if (!s.inflight && now() - s.tried >= ttlMs) {
      s.inflight = (async () => {
        try {
          s.good = { at: now(), notices: await read(fetch) };
        } catch { /* keep the last good read */ }
        s.tried = now();
        s.inflight = null;
      })();
    }
    await s.inflight;
    return s.good && now() - s.good.at <= STALE_MS ? { checkedAt: new Date(s.good.at).toISOString(), notices: s.good.notices } : NO_DATA;
  }

  return async (req) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    const entries = await Promise.all(sources.map(async s => [s.key, await network(s).catch(() => NO_DATA)]));
    return new Response(JSON.stringify({ networks: Object.fromEntries(entries) }), {
      headers: { ...headers, 'Cache-Control': 'public, max-age=60' },
    });
  };
};

export default createServiceStatus({ fetch: (...args) => fetch(...args) });

export const config = { path: '/api/service-status' };
