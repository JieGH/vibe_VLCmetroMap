// EMT's notices (#295): the status page, one `section.estado-servicio` per active notice, read in Spanish and Valencian.
// The pages are 3.2 MB because every line icon is an inline image, so they are searched with indexOf and never parsed as HTML:
// this runs on a Cloudflare request with about 10 ms of CPU.
import { RENFE_USER_AGENT as BROWSER_USER_AGENT } from '../functions/renfe-proxy.js';
import { madridDay } from '../../src/utils/operatorNotices.js';

const PAGES = { es: 'https://www.emtvalencia.es/wp/estado-del-servicio/', ca: 'https://www.emtvalencia.es/wp/ca/estat-del-servei/' };
const KINDS = { incidencia: 'incident', normalizacion: 'resolved' };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  dec || hex ? String.fromCodePoint(dec ? +dec : parseInt(hex, 16)) : NAMED[name.toLowerCase()] ?? all);
const plain = (s) => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const between = (s, from, to, at = 0) => {
  const i = s.indexOf(from, at);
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
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDate() !== +d) throw new Error('bad date'); // 31/02 would roll over to March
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

function noticeOf(section) {
  const head = between(section, '<h2>', '</h2>');
  const link = between(head, 'href="', '"');
  const type = between(section, 'assets/emt_', '_icon');
  const lines = section.indexOf('estado-servicio-lineas');
  const body = between(section, 'estado-servicio-descripcion-corta">', '<div class="estado-servicio-lineas', 0) ?? '';
  if (!head || !type || lines < 0) throw new Error('not a notice');
  return {
    type,
    link: /^https:\/\/www\.emtvalencia\.es\//.test(link) ? link : null,
    title: plain(head),
    body: plain(body),
    lines: linesOf(section.slice(lines)),
    ...datesOf(between(section, 'estado-servicio-fechas-estado', 'class="estado-servicio-descripcion"')),
  };
}

/** The notices of one page, in page order. Throws when the page has not the expected structure. */
export function parseEmtPage(html) {
  const from = html.indexOf('class="resultado-estados"');
  const to = from < 0 ? -1 : html.indexOf('class="paginacion-servicios"', from);
  if (to < 0) throw new Error('not the EMT status page');
  const notices = [];
  let failed = 0;
  for (let s = html.indexOf('<section class="estado-servicio">', from); s >= 0 && s < to; s = html.indexOf('<section class="estado-servicio">', s + 1)) {
    try { notices.push(noticeOf(html.slice(s, html.indexOf('</section>', s)))); } catch { failed++; }
  }
  if (!notices.length && (failed || html.slice(from, to).includes('estado-servicio'))) throw new Error('no notice could be read');
  return notices;
}

// The two pages order their notices differently and translate the link, but a notice has the same kind, dates and lines in both. One notice
// per such key on both sides is a pair; anything else (a key shared by several) stays unpaired, because a wrong pair would hide a notice.
const keyOf = (n) => [n.type, n.start, n.end, n.lines].join('|');

export function pairEmtNotices({ es = [], ca = [] }) {
  const count = (list) => list.reduce((m, n) => m.set(keyOf(n), (m.get(keyOf(n)) ?? 0) + 1), new Map());
  const [inEs, inCa] = [count(es), count(ca)];
  const partner = new Map(ca.filter((n) => inCa.get(keyOf(n)) === 1 && inEs.get(keyOf(n)) === 1).map((n) => [keyOf(n), n]));
  const text = (n) => ({ title: n.title, body: n.body });
  const make = (n, texts) => ({ id: n.link ?? keyOf(n), kind: KINDS[n.type] ?? null, lines: n.lines, start: n.start, end: n.end, texts, link: n.link });
  const paired = new Set();
  const out = es.map((n) => {
    const p = partner.get(keyOf(n));
    if (p) paired.add(p);
    return make(n, { es: text(n), ...(p && { ca: text(p) }) });
  });
  return [...out, ...ca.filter((n) => !paired.has(n)).map((n) => make(n, { ca: text(n) }))];
}

async function page(fetch, url) {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_USER_AGENT, 'Accept': 'text/html' }, signal: AbortSignal.timeout(7500) });
  if (!res.ok) throw new Error(`EMT ${res.status}`);
  return parseEmtPage(await res.text());
}

export const emt = {
  key: 'emt',
  read: async (fetch) => {
    const [es, ca] = await Promise.allSettled([page(fetch, PAGES.es), page(fetch, PAGES.ca)]);
    if (es.status === 'rejected' && ca.status === 'rejected') throw es.reason;
    return pairEmtNotices({ es: es.value, ca: ca.value });
  },
};
