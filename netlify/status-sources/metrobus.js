// MetroBus notices (#296): the list of buttons on Met Go's "avisos de líneas" page. Each has a title and a link, mostly a PDF, in Spanish.
import lines from '../../src/data/metrobus/lines.json' with { type: 'json' };

const PAGE = 'https://metgovalencia.com/avisos-de-lineas/';
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const KNOWN = new Set(lines.map(l => l.shortName));
// The list sits in the page's main content, after a sentence about the service of the metropolitan buses. Menu, footer and cookie banner are outside it.
const CONTENT = /<div id="page-main-content"[^>]*>([\s\S]*?)<\/article>/;
const MARKER = 'Autobuses Metropolitanos';
const BUTTON = /<div class="vc_btn3-container[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/g;
// "líneas 130B, 136C y 140N" (and "línea 111"): only a number the app knows as a line, so a year, a road or a stop code is never one.
const NAMED = /l[ií]neas?\s+(\d{3}[A-Z]?(?:\s*(?:,|y|i|e)\s*\d{3}[A-Z]?)*)(?![\w-])/gi;

const NAMES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', ccedil: 'ç' };
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => NAMES[n] ?? m);
const text = (html) => decode(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function metgoLink(attrs) {
  const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
  try {
    const url = new URL(decode(href ?? ''));
    return url.protocol === 'https:' && (url.hostname === 'metgovalencia.com' || url.hostname.endsWith('.metgovalencia.com')) ? url.href : null;
  } catch { return null; }
}

const linesOf = (title) => [...new Set([...title.matchAll(NAMED)].flatMap(m => m[1].match(/\d{3}[A-Z]?/g)).filter(l => KNOWN.has(l)))];

// "Actualizado a fecha 22/12/2026 – 9:00" is the operator's own date for the whole list.
function updatedOf(content) {
  const m = /Actualizado a fecha\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text(content));
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d ? day.toISOString().slice(0, 10) : null;
}

/** Notices of the page, with the operator's date when it can be read. Throws when the page is not the expected one. */
export function parseMetgo(html) {
  const content = CONTENT.exec(html)?.[1];
  if (!content || !text(content).includes(MARKER)) throw new Error('not the Met Go notices page');
  const notices = [...content.matchAll(BUTTON)].flatMap(([, attrs, inner]) => {
    const title = text(inner);
    return title ? [{ id: `metgo-${slug(title)}`, kind: null, lines: linesOf(title), start: null, end: null, texts: { es: { title, body: '' } }, link: metgoLink(attrs) }] : [];
  });
  const updatedAt = updatedOf(content);
  return { notices, ...(updatedAt && { updatedAt }) };
}

export const metrobus = {
  key: 'metrobus',
  parse: parseMetgo,
  read: async (fetch) => {
    const res = await fetch(PAGE, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Met Go ${res.status}`);
    return parseMetgo(await res.text());
  },
};
