// Renfe's notices (#293): the GTFS-RT alerts of all Spain, of which only Valencia's lines are used.
import { RENFE_USER_AGENT } from '../functions/renfe-proxy.js';
import { LABEL } from '../../src/utils/operatorNotices.js';

const TITLE_MAX = 90;
const RENFE_LINK = /(?<![@\w./-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*renfe\.com(?![\w-]|\.\w)(?:\/[^\s<>"']*)?/i;

const iso = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/\r\n?/g, '\n').trim();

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

export const renfe = {
  key: 'renfe',
  ttlMs: 2 * 60 * 1000,
  read: async (fetch) => {
    const res = await fetch('https://gtfsrt.renfe.com/alerts.json', {
      headers: { 'User-Agent': RENFE_USER_AGENT, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Renfe ${res.status}`);
    return parseRenfeAlerts(JSON.parse(await res.text()));
  },
};
