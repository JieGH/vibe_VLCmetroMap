// What the four readers share: the browser User-Agent the operators' sites require, and turning page HTML into plain text.
export { RENFE_USER_AGENT as BROWSER_UA } from '../functions/renfe-proxy.js';

export const TITLE_MAX = 90;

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

/** `text` cut at a word near TITLE_MAX, with "…", when it is longer. */
export function short(text) {
  if (text.length <= TITLE_MAX) return text;
  const space = text.lastIndexOf(' ', TITLE_MAX);
  return `${text.slice(0, space > 0 ? space : TITLE_MAX).replace(/[\s,;:.]+$/, '')}…`;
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
