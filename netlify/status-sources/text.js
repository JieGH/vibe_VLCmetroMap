// What the readers share: the browser User-Agent the operators' sites require, turning page HTML into plain text, and reading one URL in every language.
import { DESKTOP_USER_AGENT as BROWSER_UA } from '../../src/utils/userAgent.js';
export { BROWSER_UA };

// For the readers the app runs too (ADR-0040): older Android WebViews lack AbortSignal.timeout.
export const timeoutSignal = (ms) => {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), ms);
  return ctl.signal;
};

// A body that was not sent to its end. The app's Direct Read takes it for no answer, and `npm run check:status` watches the pages it reads.
export const isCut = (text) => {
  const t = text.trim();
  return !t || (t.startsWith('{') && !t.endsWith('}')) || (/^<(!doctype|html)/i.test(t) && !/<\/html>/i.test(t));
};

const TITLE_MAX = 90;
export const LANGS = ['es', 'ca', 'en'];

// shortcut: only these named entities (and numeric ones) are decoded; the pages are UTF-8, so add a name here if one shows up raw.
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', laquo: '«', raquo: '»', middot: '·', euro: '€',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', agrave: 'à', egrave: 'è', igrave: 'ì', ograve: 'ò', ugrave: 'ù', ntilde: 'ñ', uuml: 'ü', iuml: 'ï', ccedil: 'ç',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Agrave: 'À', Egrave: 'È', Ograve: 'Ò', Ntilde: 'Ñ', Uuml: 'Ü', Ccedil: 'Ç',
};
export const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all; // fromCodePoint throws above this
});

// Tags go first, then entities, so an escaped "<" in a text stays text.
export const plain = (html) => decode(html.replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** `text` cut at a word near `max` (a title length by default), with "…", when it is longer. */
export function short(text, max = TITLE_MAX) {
  if (text.length <= max) return text;
  const space = text.lastIndexOf(' ', max);
  return `${text.slice(0, space > 0 ? space : max).replace(/[\s,;:.]+$/, '')}…`;
}

/** A title and body for a long title: the title is cut and the body starts with all of it, so no text is lost. */
export function titled(full, body = '') {
  const title = short(full);
  return { title, body: title === full ? body : [full, body].filter(Boolean).join(' ') };
}

/** The same list with a suffix on repeated ids. */
export function uniqueIds(list) {
  const used = new Set();
  return list.map((n) => {
    let id = n.id;
    for (let i = 2; used.has(id); i++) id = `${n.id}-${i}`;
    used.add(id);
    return { ...n, id };
  });
}

/** Reads `url(language)` in every language at once (the engine allows 8 s for the whole read). Gives [language, text] of those that answered, throws when none did.
 *  `post(language)` is a form body: the request is then an AJAX POST. */
export async function readAll(fetch, url, accept, timeoutMs = 7000, post = null) {
  const all = await Promise.allSettled(LANGS.map(async (l) => {
    const res = await fetch(url(l), {
      headers: { 'User-Agent': BROWSER_UA, Accept: accept, ...(post && { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' }) },
      ...(post && { method: 'POST', body: post(l) }),
      signal: timeoutSignal(timeoutMs),
    });
    if (!res.ok) throw new Error(`${new URL(url(l)).hostname} ${l} ${res.status}`);
    return [l, await res.text()];
  }));
  const good = all.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  if (!good.length) throw all[0].reason;
  return good;
}

/** The items of several languages' lists as one list of { language: item }: by position when every list is equally long, else the longest list alone,
 *  because a wrong pair would put two notices in one. `lists` is [[language, items]], not empty. */
export function pairLists(lists) {
  const longest = lists.reduce((a, b) => (b[1].length > a[1].length ? b : a));
  const use = lists.every(([, items]) => items.length === longest[1].length) ? lists : [longest];
  return longest[1].map((_, i) => Object.fromEntries(use.map(([l, items]) => [l, items[i]])));
}
