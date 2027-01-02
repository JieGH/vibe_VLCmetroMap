// Renfe's notices (#293): the GTFS-RT alerts of all Spain, of which only those about Valencia's lines and Stations are used.
import { BROWSER_UA, decode, short, plain as flat, timeoutSignal } from './text.js';
import { LABEL } from '../../src/utils/operatorNotices.js';
import stations from '../../src/data/renfe/stations.json' with { type: 'json' };

// The Stations that have a board: a notice may name one by its code and no line (ADR-0033 decision 11).
const STATIONS = new Set(stations.filter((s) => s.lines.length || s.allTrains).map((s) => s.id.replace('renfe:', '')));

const RENFE_LINK = /(?<![@\w./-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*renfe\.com(?![\w-]|\.\w)(?:\/[^\s<>"']*)?/i;

const iso = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
// Line breaks stay: the title is the first line or sentence, so this is not text.js's plain.
const plain = (s) => decode(s.replace(/<[^<>]*>/g, '')).replace(/\r\n?/g, '\n').trim();

// The first sentence after the line label, cut at a word when it runs past the title length.
const titleOf = (text) => short(text.replace(LABEL, '').split(/(?<=[.!?])\s/)[0].split('\n')[0]);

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
    const informed = alert?.informedEntity ?? [];
    const routes = informed.map(e => e.routeId).filter(r => typeof r === 'string' && r.startsWith('40'));
    const stops = [...new Set(informed.map(e => e.stopId).filter(s => STATIONS.has(s)))];
    if (!routes.length && !stops.length) return [];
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
      ...(stops.length && { stops }),
      start: iso(period?.start),
      end: iso(period?.end),
      texts,
      link: renfeLink(es ?? ''),
    }];
  });
}

const DETAILS_MAX = 500;
const hasDetails = (link) => { try { return /\/(?:avisos|noticias)\//.test(new URL(link).pathname); } catch { return false; } };

/** The reason a Renfe notice page gives: the paragraphs of the text blocks after the one with the heading (the heading's own block only has a date line),
 *  or the heading when there are none, cut at a word near 500 characters. '' when there is none. */
export function parseRenfePage(html) {
  if (/Esta página no existe/i.test(html)) return '';
  const blocks = [...html.matchAll(/<wrg-richtext\b[^>]*>([\s\S]*?)<\/wrg-richtext>/g)].map((m) => m[1]);
  const first = blocks.findIndex((b) => /<h1\b/.test(b));
  if (first < 0) return '';
  const paragraphs = blocks.slice(first + 1).flatMap((b) => [...b.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => flat(m[1]))).filter(Boolean);
  const pieces = (paragraphs.length ? paragraphs : [flat(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(blocks[first])[1])]).filter(Boolean);
  return short(pieces.map((p) => (/[.!?:]$/.test(p) ? p : `${p}.`)).join(' '), DETAILS_MAX);
}

export const renfe = {
  key: 'renfe',
  ttlMs: 2 * 60 * 1000,
  read: async (fetch) => {
    const res = await fetch('https://gtfsrt.renfe.com/alerts.json', {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' },
      signal: timeoutSignal(8000),
    });
    if (!res.ok) throw new Error(`Renfe ${res.status}`);
    const notices = parseRenfeAlerts(JSON.parse(await res.text()));
    // The alert only points at a page; the page says why. Each distinct link is read once, and a page that fails leaves its notice as it is.
    const links = [...new Set(notices.filter((n) => n.texts.es && n.link && hasDetails(n.link)).map((n) => n.link))];
    const details = new Map(await Promise.all(links.map(async (link) => {
      try {
        const page = await fetch(link, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' }, signal: timeoutSignal(3000) });
        return [link, page.ok ? parseRenfePage(await page.text()) : ''];
      } catch { return [link, '']; }
    })));
    return notices.map((n) => {
      const more = details.get(n.link);
      if (!more) return n;
      const body = n.texts.es.body.replace(/\s*M[aá]s información:?\s*https?:\/\/\S*\s*$/i, '');
      return { ...n, texts: { ...n.texts, es: { ...n.texts.es, body: `${body} ${more}` } } };
    });
  },
};
