// Status Check (#298, ADR-0026): `npm run check:status` reads every live source of the service status with the route's own readers and says
// whether it still has the expected structure, how many notices it holds, and per language where the source has several.
// Exits 1 when a source is broken. One request per source and language.
import { BROWSER_UA } from '../netlify/status-sources/text.js';
import { parseEmtPage, PAGES as EMT_PAGES } from '../netlify/status-sources/emt.js';
import { parsePage, PAGE as MV_PAGE, FEED as MV_FEED, LANGS } from '../netlify/status-sources/metrovalencia.js';
import { parseMetgo } from '../netlify/status-sources/metrobus.js';
import { parseRenfeAlerts } from '../netlify/status-sources/renfe.js';
import { summarize } from './checkStatusCore.mjs';

const get = async (url, accept) => {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: accept }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};
const feedList = (text) => {
  const list = JSON.parse(text)?.incidencias;
  if (!Array.isArray(list)) throw new Error('no incidencias list');
  return list;
};

const checks = [
  ...LANGS.map((lang) => ({ source: 'Metrovalencia feed', lang, count: async () => feedList(await get(MV_FEED(lang), 'application/json')).length })),
  ...LANGS.map((lang) => ({ source: 'Metrovalencia notices', lang, count: async () => parsePage(await get(MV_PAGE[lang], 'text/html')).notices.length })),
  ...Object.entries(EMT_PAGES).map(([lang, url]) => ({ source: 'EMT status page', lang, count: async () => {
    const { notices, partial } = parseEmtPage(await get(url, 'text/html'));
    if (partial) throw new Error(`${notices.length} notices read, but the page has text or pages beyond them`);
    return notices.length;
  } })),
  { source: 'MetroBus (Met Go)', count: async () => parseMetgo(await get('https://metgovalencia.com/avisos-de-lineas/', 'text/html')).notices.length },
  { source: 'Renfe alerts', count: async () => parseRenfeAlerts(JSON.parse(await get('https://gtfsrt.renfe.com/alerts.json', 'application/json'))).length },
];

const rows = await Promise.all(checks.map(async ({ source, lang, count }) => {
  try { return { source, lang, count: await count() }; } catch (err) { return { source, lang, error: err?.message ?? String(err) }; }
}));
const { lines, code } = summarize(rows);
console.log(lines.join('\n'));
process.exit(code);
