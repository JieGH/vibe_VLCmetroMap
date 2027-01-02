// Status Check (#298, ADR-0026): `npm run check:status` reads every live source of the service status with the route's own readers and says
// whether it still has the expected structure, how many notices it holds, and per language where the source has several.
// Exits 1 when a source is broken. One request per source and language.
import { BROWSER_UA, isCut } from '../netlify/status-sources/text.js';
import { parseEmtPage, PAGES as EMT_PAGES } from '../netlify/status-sources/emt.js';
import { parsePage, parseAlerts, AJAX, PAGE as MV_PAGE, FEED as MV_FEED, LANGS } from '../netlify/status-sources/metrovalencia.js';
import { parseAirportPage, PAGE as AIRPORT_PAGE } from '../netlify/status-sources/airport.js';
import { airportFlights } from '../netlify/status-sources/airportFlights.js';
import { parseMetgo } from '../netlify/status-sources/metrobus.js';
import { parseRenfeAlerts } from '../netlify/status-sources/renfe.js';
import { summarize } from './checkStatusCore.mjs';

const get = async (url, accept) => {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: accept }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  // The app drops a page that does not end (ADR-0040), so a page that never does would be lost to its Direct Read.
  if (isCut(text)) throw new Error('the page is cut at the end');
  return text;
};
// Each incident must have a translation with a text in the language asked: the route shows the generic title otherwise.
const feedList = (text, lang) => {
  const { incidencias: list, incidencias_translations: all } = JSON.parse(text) ?? {};
  if (!Array.isArray(list)) throw new Error('no incidencias list');
  const bad = list.filter((e) => !(all ?? []).some((t) => t?.incidencia_id === e?.id && String(t.locale).toLowerCase() === lang && `${t.titulo ?? ''}${t.descripcion ?? ''}`.trim()));
  if (bad.length) throw new Error(`${bad.length} of ${list.length} incidents have no readable text (id ${bad[0]?.id})`);
  return list;
};
const alerts = async (lang) => {
  const res = await fetch(AJAX, {
    method: 'POST', signal: AbortSignal.timeout(15000), body: new URLSearchParams({ action: 'formularios_ajax', data: `action=comprobar-usuario&lang=${lang}` }),
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { items, partial } = parseAlerts(await res.text(), lang);
  if (partial) throw new Error(`${items.length} notices read, but the page's own count is higher`);
  return items.length;
};

const checks = [
  ...LANGS.map((lang) => ({ source: 'Metrovalencia feed', lang, count: async () => feedList(await get(MV_FEED(lang), 'application/json'), lang).length })),
  ...LANGS.map((lang) => ({ source: 'Metrovalencia home page', lang, count: () => alerts(lang) })),
  ...LANGS.map((lang) => ({ source: 'Metrovalencia notices', lang, count: async () => parsePage(await get(MV_PAGE[lang], 'text/html')).notices.length })),
  ...Object.entries(EMT_PAGES).map(([lang, url]) => ({ source: 'EMT status page', lang, count: async () => {
    const { notices, partial } = parseEmtPage(await get(url, 'text/html'));
    if (partial) throw new Error(`${notices.length} notices read, but the page has text or pages beyond them`);
    return notices.length;
  } })),
  { source: 'MetroBus (Met Go)', count: async () => parseMetgo(await get('https://metgovalencia.com/avisos-de-lineas/', 'text/html')).notices.length },
  ...LANGS.map((lang) => ({ source: 'Airport notices', lang, count: async () => parseAirportPage(await get(AIRPORT_PAGE[lang], 'text/html')).length })),
  { source: 'Airport flights', count: async () => { const out = await airportFlights.read(fetch); return (out.notices ?? out).length; } },
  { source: 'Renfe alerts', count: async () => parseRenfeAlerts(JSON.parse(await get('https://gtfsrt.renfe.com/alerts.json', 'application/json'))).length },
];

const rows = await Promise.all(checks.map(async ({ source, lang, count }) => {
  try { return { source, lang, count: await count() }; } catch (err) { return { source, lang, error: err?.message ?? String(err) }; }
}));
const { lines, code } = summarize(rows);
console.log(lines.join('\n'));
process.exit(code);
