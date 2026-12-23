// Metrovalencia's notices (#294): FGV's incident feed and Metrovalencia's notices page, each read in es, ca and en.
// The languages that answer are enough: a notice must not stay hidden because its translation could not be read.
import { RENFE_USER_AGENT as BROWSER_UA } from '../functions/renfe-proxy.js';

const LANGS = ['es', 'ca', 'en'];
const PAGE = { es: 'https://www.metrovalencia.es/es/avisos-e-incidencias/', ca: 'https://www.metrovalencia.es/ca/avisos-i-incidencies/', en: 'https://www.metrovalencia.es/en/service-updates/' };
const FEED = (l) => `https://www.fgv.es/fgv/app/${l}/api/v1/V/incidencias`;
const TITLE_MAX = 90;

// shortcut: only these named entities (and numeric ones) are decoded; the page is UTF-8, add a name here if one shows up raw.
const ENTITIES ={ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(d ? +d : parseInt(x, 16)) : ENTITIES[n.toLowerCase()] ?? m));
// Tags go first, then entities, so an escaped "<" in a text stays text.
const plain = (html) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const short = (s) => (s.length > TITLE_MAX ? `${s.slice(0, s.lastIndexOf(' ', TITLE_MAX) > 0 ? s.lastIndexOf(' ', TITLE_MAX) : TITLE_MAX)}…` : s);

// All languages in parallel: the engine allows 8 s for the whole read. Gives [language, text] of those that answered.
async function readAll(fetch, url, accept) {
  const all = await Promise.allSettled(LANGS.map(async (l) => {
    const res = await fetch(url(l), { headers: { 'User-Agent': BROWSER_UA, Accept: accept }, signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error(`Metrovalencia ${l} ${res.status}`);
    return [l, await res.text()];
  }));
  const good = all.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  if (!good.length) throw all[0].reason;
  return good;
}

// The page template's class is in <body> in every language, also with no notices; the article section is where they are.
const isNoticesPage = (html) => /<body[^>]*\bpage-template-page-consulta-avisos\b/.test(html) && html.includes('itemprop="articleBody"');

// "Todos los ascensores en funcionamiento.", "Tots els ascensors en funcionament.": the page's text when it has no notices.
const ALL_WORKING = /^(?:todos los|tots els|all (?:the )?)\s*(?:ascensor|lift|elevator)[^,;]* (?:en funciona|working|in service|in operation|operational)/i;

function parsePage(html) {
  if (!isNoticesPage(html)) throw new Error('not the notices page');
  const from = html.indexOf('>', html.indexOf('itemprop="articleBody"')) + 1;
  const side = html.indexOf('sidebar-noticia', from);
  let region = html.slice(from, side < 0 ? undefined : html.lastIndexOf('<', side)); // up to the sidebar's opening tag
  const out = [];
  region = region.replace(/<section\b([^>]*)>([\s\S]*?)<\/section>/g, (_, attrs, inner) => {
    const id = /data-estacion="(\d+)"/.exec(inner)?.[1];
    const station = /js-acciones-estacion[^>]*>([\s\S]*?)<\/p>/.exec(inner)?.[1];
    // The fault and the address are one text separated by a run of blanks.
    const [fault, ...address] = (/nombre-estacion[^>]*>([\s\S]*?)<\/div>/.exec(inner)?.[1] ?? '').replace(/<[^>]*>/g, '').split(/\s{3,}/).map(plain).filter(Boolean);
    if (ALL_WORKING.test(plain(inner))) return '';
    if (attrs.includes('linea--aviso-accesibilidad') && id && station !== undefined && fault) {
      const title = [plain(station), fault].filter(Boolean).join(': ');
      const lines = [...new Set([...inner.matchAll(/\balt="[^"]*?(\d+)\s*"/g)].map((m) => m[1]))].sort((a, b) => a - b);
      out.push({ id: `access-${id}-${out.filter((n) => n.id.startsWith(`access-${id}-`)).length}`, // a station can have several faults
        kind: 'access', lines, title, body: [title, ...address].join('. ') });
    } else { // a notice of another kind, or a lift section that changed: still a notice
      const body = plain(inner);
      out.push({ id: `page-${out.length}`, kind: null, lines: [], title: short(body), body });
    }
    return '';
  });
  if (plain(region)) throw new Error('text on the notices page that is not in a notice');
  return out;
}

export const metrovalenciaPage = {
  key: 'metrovalencia-page',
  network: 'metrovalencia',
  ttlMs: 10 * 60 * 1000,
  read: async (fetch) => {
    const parsed = (await readAll(fetch, (l) => PAGE[l], 'text/html')).map(([l, html]) => [l, parsePage(html)]);
    // The first language that answered (Spanish, as a rule) says there is nothing: English may word that in a way we do not know.
    if (!parsed[0][1].length) return [];
    const byId = new Map();
    for (const [l, list] of parsed) for (const { title, body, ...n } of list) {
      const e = byId.get(n.id) ?? { ...n, id: `metrovalencia-${n.id}`, start: null, end: null, texts: {}, link: PAGE.es };
      e.texts[l] = { title, body };
      byId.set(n.id, e);
    }
    return [...byId.values()];
  },
};

// The real shape of an entry is not known yet (the feed has always been empty): take a short text from the usual keys, else the generic title.
const TEXT_KEYS = ['titulo', 'title', 'texto', 'text', 'descripcion', 'description', 'mensaje', 'message'];
const GENERIC = { es: 'Incidencia', ca: 'Incidència', en: 'Incident' };
const entryText = (e) => {
  const v = typeof e === 'string' ? e : TEXT_KEYS.map((k) => e?.[k]).find((x) => typeof x === 'string' && plain(x));
  return v ? short(plain(v)) : null;
};

export const metrovalenciaFeed = {
  key: 'metrovalencia-feed',
  network: 'metrovalencia',
  ttlMs: 2 * 60 * 1000,
  read: async (fetch) => {
    const lists = (await readAll(fetch, FEED, 'application/json')).flatMap(([l, text]) => {
      try {
        const list = JSON.parse(text)?.incidencias;
        return Array.isArray(list) ? [[l, list]] : [];
      } catch { return []; }
    });
    if (!lists.length) throw new Error('no incidencias list');
    const longest = lists.reduce((a, b) => (b[1].length > a[1].length ? b : a))[1];
    return longest.map((e, i) => {
      const found = entryText(e);
      if (!found) console.warn(`service-status: metrovalencia incident not readable: ${JSON.stringify(e)?.slice(0, 500)}`);
      return {
        id: `metrovalencia-feed-${e?.id ?? i}`,
        kind: 'disruption',
        lines: [],
        start: null,
        end: null,
        // Entries are paired across languages by position.
        texts: Object.fromEntries(lists.filter(([, list]) => list[i] !== undefined).map(([l, list]) => [l, { title: entryText(list[i]) ?? GENERIC[l] }])),
        link: PAGE.es,
      };
    });
  },
};
