// MetroBus notices (#296): the list of buttons on Met Go's "avisos de líneas" page. Each has a title and a link, mostly a PDF, in Spanish.
import { BROWSER_UA, decode, plain, titled, uniqueIds, timeoutSignal } from './text.js';
import lines from '../../src/data/metrobus/lines.json' with { type: 'json' };

const PAGE = 'https://metgovalencia.com/avisos-de-lineas/';
const KNOWN = new Set(lines.map(l => l.shortName));
// The list sits in the page's main content, after a sentence about the service of the metropolitan buses. Menu, footer and cookie banner are outside it.
const CONTENT = /<div id="page-main-content"[^>]*>([\s\S]*?)<\/article>/;
const MARKER = 'Autobuses Metropolitanos';
const ANCHOR = /<a\b([^<>]*)>((?:(?!<a\b)[\s\S])*?)<\/a>/gi;
// All the text the content has beside the links.
const AROUND = [/En esta página [^.]{0,150}?Autobuses Metropolitanos\.?/, /Actualizado a fecha[\d\s/:.–-]*h?\.?/];
// Links to the page itself or the home page are navigation, not notices.
const NOT_NOTICE = new Set(['/', '/avisos-de-lineas', '/avisos-de-lineas/']);
// "líneas 130B, 136C y 140N" (and "línea 111"): only a number the app knows as a line, so a year, a road or a stop code is never one.
const NAMED = /l[ií]neas?\s+(\d{3}[A-Z]?(?:\s*(?:,|y|i|e)\s*\d{3}[A-Z]?)*)(?![\w-])/gi;

const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function metgoLink(attrs) {
  const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(attrs)?.[2];
  try {
    if (!href) return null;
    const url = new URL(decode(href), PAGE);
    return url.protocol === 'https:' && (url.hostname === 'metgovalencia.com' || url.hostname.endsWith('.metgovalencia.com')) ? url : null;
  } catch { return null; }
}

// "líneas 136" is the family 136A, 136B and 136C, unless a line has just that number.
const family = (l) => (KNOWN.has(l) ? [l] : [...KNOWN].filter(k => k.slice(0, -1) === l));
const linesOf = (title) => [...new Set([...title.matchAll(NAMED)].flatMap(m => m[1].match(/\d{3}[A-Z]?/g)).flatMap(family))];
// "Horarios de Navidad" has no line and no date: the special timetable of every line, for as long as it is listed (#526). The whole title must be
// that, so one about a sales point, a fair or also a detour is not. shortcut: a season not in the list shows under Status only; add it here.
const SEASON = '(?:navidad(?:es)?|fiestas(?: navideñas| de navidad)?|nochebuena|nochevieja|año nuevo|reyes|fallas|semana santa|pascua|verano|invierno|julio|agosto|festivos)';
const EVERY_LINE = new RegExp(`^(?:nuevos? )?horarios?(?: especial(?:es)?)?(?: (?:de|en|para))?(?: (?:la|el|las|los))? ${SEASON}(?:(?:,| y| e) ${SEASON})*(?:(?: -)? (?:de )?\\d{4}(?: ?[/-] ?\\d{2,4})?)?\\.?$`, 'i');

// "Actualizado a fecha 22/12/2026 – 9:00" is the operator's own date for the whole list.
function updatedOf(content) {
  const m = /Actualizado a fecha\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(plain(content));
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d ? day.toISOString().slice(0, 10) : null;
}

/** Notices of the page, with the operator's date when it can be read; `partial` when it holds text or links that are in no notice. Throws when the page is not the expected one. */
export function parseMetgo(html) {
  const content = CONTENT.exec(html)?.[1];
  if (!content || !plain(content).includes(MARKER)) throw new Error('not the Met Go notices page');
  // Every link to a document or page of metgovalencia.com is a notice, whatever its markup; so is every button of the list, whatever its address.
  let unread = plain(AROUND.reduce((s, re) => s.replace(re, ''), plain(content.replace(ANCHOR, ' ')))) !== '';
  const notices = [...content.matchAll(ANCHOR)].flatMap(([, attrs, inner]) => {
    const url = metgoLink(attrs);
    if (url && NOT_NOTICE.has(url.pathname)) return [];
    if (!url && !/\bvc_btn3\b/.test(attrs)) { unread = true; return []; }
    const title = plain(inner);
    if (!title) throw new Error('a link of the Met Go notices has no text');
    const every = EVERY_LINE.test(title.normalize('NFC').replace(/[–—]/g, '-').replace(/[\s()]+/g, ' ').trim());
    return [{ id: `metgo-${slug(title)}`, kind: null, lines: every ? [...KNOWN] : linesOf(title), ...(every && { special: true }), start: null, end: null, texts: { es: titled(title) }, link: url?.href ?? null }];
  });
  if (unread && !notices.length) throw new Error('no notice could be read');
  const updatedAt = updatedOf(content);
  return { notices: uniqueIds(notices), ...(updatedAt && { updatedAt }), ...(unread && { partial: true }) };
}

export const metrobus = {
  key: 'metrobus',
  read: async (fetch) => {
    const res = await fetch(PAGE, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' }, signal: timeoutSignal(8000) });
    if (!res.ok) throw new Error(`Met Go ${res.status}`);
    return parseMetgo(await res.text());
  },
};
