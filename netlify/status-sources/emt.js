// EMT's notices (#295): the status page, one `section.estado-servicio` per active notice, read in Spanish and Valencian.
// The pages are 3.2 MB because every line icon is an inline image, so they are searched, never parsed as HTML:
// this runs on a Cloudflare request with about 10 ms of CPU.
import { BROWSER_UA, decode, plain, timeoutSignal, titled, uniqueIds } from './text.js';
import { madridDay } from '../../src/utils/operatorNotices.js';
import { EMT_DIRECT_TTL_MS } from '../../src/utils/networkEntry.js';

export const PAGES = { es: 'https://www.emtvalencia.es/wp/estado-del-servicio/', ca: 'https://www.emtvalencia.es/wp/ca/estat-del-servei/' };
const KINDS = { incidencia: 'incident', normalizacion: 'resolved' };
// A section with this class, and perhaps others: "estado-servicio-lineas" is not it.
const SECTION = /<section\b[^<>]*\bclass="(?:[^"<>]*\s)?estado-servicio(?:\s[^"<>]*)?"[^<>]*>/g;

const between = (s, from, to) => {
  const i = s.indexOf(from);
  const j = i < 0 ? -1 : s.indexOf(to, i + from.length);
  return j < 0 ? null : s.slice(i + from.length, j);
};

const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hourCycle: 'h23', hour: '2-digit' });
// Midnight in Madrid at the start of a day: 22:00 or 23:00 UTC the evening before, whichever the clock says (the clocks change at night, never at midnight).
function madridMidnight(y, m, d) {
  const utc = Date.UTC(y, m - 1, d);
  const day = new Date(utc).toISOString().slice(0, 10);
  const at = [utc - 36e5, utc - 72e5].find((t) => hourFormat.format(t) === '00' && madridDay(t) === day);
  if (at === undefined) throw new Error(`bad date ${d}/${m}/${y}`);
  return at;
}

// "Desde: 24/12/2026", "Hasta: 01/01/2027" (Valencian: "Des de", "Fins a"). A notice that ends today is still in force, so the end is the last millisecond of its day.
function datesOf(block) {
  const out = { start: null, end: null };
  for (const [, label, d, m, y] of block.matchAll(/<strong>([^<]*)<\/strong>\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) {
    const day = new Date(Date.UTC(y, m - 1, d));
    if (day.getUTCDate() !== +d || day.getUTCMonth() !== m - 1) throw new Error('bad date'); // 31/02 would roll over to March, month 13 to January
    if (/^des/i.test(label)) out.start = new Date(madridMidnight(+y, +m, +d)).toISOString();
    else if (/^(hasta|fins)/i.test(label)) out.end = new Date(madridMidnight(+y, +m, +d + 1) - 1).toISOString();
  }
  if (!out.start) throw new Error('no start');
  return out;
}

// The app names EMT lines "4", "99", "C1": the page says "Línea 04 - ...".
function linesOf(block) {
  const lines = [];
  for (let i = block.indexOf('alt="'); i >= 0; i = block.indexOf('alt="', i + 5)) {
    const name = /^L[ií]n[ei]a (\S+)/.exec(block.slice(i + 5, i + 40))?.[1];
    if (name && !lines.includes(name.replace(/^0+(?=\d)/, ''))) lines.push(name.replace(/^0+(?=\d)/, ''));
  }
  return lines;
}

const headOf = (section) => /<h2\b[^<>]*>([\s\S]*?)<\/h2>/.exec(section)?.[1] ?? null;
const linkOf = (head) => {
  const href = decode(between(head ?? '', 'href="', '"') ?? ''); // the page writes & as &amp; in an address
  return /^https:\/\/www\.emtvalencia\.es\//.test(href) ? href : null;
};

function noticeOf(section) {
  const head = headOf(section);
  const type = between(section, 'assets/emt_', '_icon');
  const linesAt = section.indexOf('estado-servicio-lineas');
  if (!head || !type || linesAt < 0) throw new Error('not a notice');
  const body = between(section, 'estado-servicio-descripcion-corta">', '<div class="estado-servicio-lineas') ?? '';
  return {
    type,
    link: linkOf(head),
    ...titled(plain(head), plain(body)),
    lines: linesOf(section.slice(linesAt)),
    ...datesOf(between(section, 'estado-servicio-fechas-estado', 'class="estado-servicio-descripcion"')),
  };
}

// A section that cannot be read as a notice is still one: it shows what text it has, with no kind, dates or lines. It is not an empty list,
// because that would read as "nothing to report" about a notice that may be a service cut.
function genericOf(section) {
  const all = plain(section);
  if (!all) throw new Error('section with no text');
  const head = headOf(section);
  return { type: null, generic: true, link: linkOf(head), lines: [], start: null, end: null, ...titled(plain(head ?? '') || all, all) };
}

/** { notices, partial } of one page, in page order. `partial`: it holds text that is in no notice we found, or a second page follows (seen in
 *  2025-10 above 24 notices; not read, because each page costs CPU). Throws when the page has not the expected structure. */
export function parseEmtPage(html) {
  const from = html.indexOf('class="resultado-estados"');
  const to = from < 0 ? -1 : html.indexOf('class="paginacion-servicios"', from);
  if (to < 0) throw new Error('not the EMT status page');
  const region = html.slice(from, to);
  const starts = [...region.matchAll(SECTION)].map((m) => m.index);
  const ends = [];
  const notices = starts.map((s, i) => {
    const close = region.indexOf('</section>', s);
    // An unclosed section ends where the next one starts, never at the end of the page.
    ends[i] = Math.min(close < 0 ? region.length : close, starts[i + 1] ?? Infinity);
    const section = region.slice(s, ends[i]);
    try { return noticeOf(section); } catch { return genericOf(section); }
  });
  // What is left between the sections, without the cut tags at both ends, has no text on the page as we know it.
  const rest = [...starts, region.length].map((s, i) => region.slice(i ? ends[i - 1] : region.indexOf('>') + 1, s)).join(' ').replace(/<[^<>]*$/, '');
  const unread = plain(rest) !== '';
  if (unread && !notices.length) throw new Error('no notice could be read');
  return { notices, partial: unread || html.slice(to, to + 5000).includes('page-numbers') };
}

// The two pages order their notices differently and translate the link, but a notice has the same kind, dates and lines in both. One notice
// per such key on both sides is a pair; anything else (a key shared by several, or a notice that could not be read) stays unpaired,
// because a wrong pair would hide a notice.
const keyOf = (n) => [n.type, n.start, n.end, n.lines].join('|');

export function pairEmtNotices({ es = [], ca = [] }) {
  const count = (list) => list.reduce((m, n) => m.set(keyOf(n), (m.get(keyOf(n)) ?? 0) + 1), new Map());
  const [inEs, inCa] = [count(es), count(ca)];
  const pairable = (n) => !n.generic && inEs.get(keyOf(n)) === 1 && inCa.get(keyOf(n)) === 1;
  const partner = new Map(ca.filter(pairable).map((n) => [keyOf(n), n]));
  // Each language keeps its own link, so a Valencian user is sent to the Valencian page.
  const text = ({ title, body, link }) => ({ title, body, link });
  const make = (n, texts) => ({ id: n.link ?? keyOf(n), kind: KINDS[n.type] ?? null, lines: n.lines, start: n.start, end: n.end, texts, link: n.link });
  const paired = new Set();
  const out = es.map((n) => {
    const p = pairable(n) && partner.get(keyOf(n));
    if (p) paired.add(p);
    return make(n, { es: text(n), ...(p && { ca: text(p) }) });
  });
  return uniqueIds([...out, ...ca.filter((n) => !paired.has(n)).map((n) => make(n, { ca: text(n) }))]);
}

async function page(fetch, url, timeoutMs = 7500) {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' }, signal: timeoutSignal(timeoutMs) });
  if (!res.ok) throw new Error(`EMT ${res.status}`);
  return parseEmtPage(await res.text());
}

export const emt = {
  key: 'emt',
  read: async (fetch) => {
    const [es, ca] = await Promise.allSettled([page(fetch, PAGES.es), page(fetch, PAGES.ca)]);
    if (es.status === 'rejected' && ca.status === 'rejected') throw es.reason;
    const read = [es.value, ca.value].filter(Boolean);
    // One language that is complete holds every notice.
    return { notices: pairEmtNotices({ es: es.value?.notices, ca: ca.value?.notices }), ...(read.every((p) => p.partial) && { partial: true }) };
  },
};

// A native app's Direct Read (ADR-0040): one page of about 2 MB, in one language, with longer for a slow connection.
export const emtIn = (lang) => ({
  key: 'emt',
  ttlMs: EMT_DIRECT_TTL_MS,
  read: async (fetch) => {
    const { notices, partial } = await page(fetch, PAGES[lang], 20_000);
    return { notices: pairEmtNotices({ [lang]: notices }), ...(partial && { partial: true }) };
  },
});
