// Metrovalencia's notices (#294): FGV's incident feed and Metrovalencia's notices page, each read in es, ca and en.
// The languages that answer are enough: a notice must not stay hidden because its translation could not be read.
import { BROWSER_UA, plain, short, uniqueIds, titled } from './text.js';

export const LANGS = ['es', 'ca', 'en'];
export const PAGE = { es: 'https://www.metrovalencia.es/es/avisos-e-incidencias/', ca: 'https://www.metrovalencia.es/ca/avisos-i-incidencies/', en: 'https://www.metrovalencia.es/en/service-updates/' };
export const FEED = (l) => `https://www.fgv.es/fgv/app/${l}/api/v1/V/incidencias`;

// All languages in parallel: the engine allows 8 s for the whole read. Gives [language, text] of those that answered.
async function readAll(fetch, url, accept, timeoutMs = 7000) {
  const all = await Promise.allSettled(LANGS.map(async (l) => {
    const res = await fetch(url(l), { headers: { 'User-Agent': BROWSER_UA, Accept: accept }, signal: AbortSignal.timeout(timeoutMs) });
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

// Gives the notices of a page and whether it says that every lift works. Text outside any section may be a service cut, so it throws an error with
// `loose`: unlike a changed template (also a throw), it fails the whole source, because another language cannot vouch for it.
export function parsePage(html) {
  if (!isNoticesPage(html)) throw new Error('not the notices page');
  const from = html.indexOf('>', html.indexOf('itemprop="articleBody"')) + 1;
  const side = html.indexOf('sidebar-noticia', from);
  const region = html.slice(from, side < 0 ? undefined : html.lastIndexOf('<', side)); // up to the sidebar's opening tag
  const SECTION = /<section\b([^<>]*)>([\s\S]*?)<\/section>/g;
  const notices = [];
  let allWorking = false;
  for (const [, attrs, inner] of region.matchAll(SECTION)) {
    const id = /data-estacion="(\d+)"/.exec(inner)?.[1];
    const station = /js-acciones-estacion[^>]*>([\s\S]*?)<\/p>/.exec(inner)?.[1];
    // The fault and the address are one text separated by a run of blanks.
    const [fault, ...address] = (/nombre-estacion[^>]*>([\s\S]*?)<\/div>/.exec(inner)?.[1] ?? '').replace(/<[^<>]*>/g, '').split(/\s{3,}/).map(plain).filter(Boolean);
    if (ALL_WORKING.test(plain(inner))) allWorking = true;
    else if (attrs.includes('linea--aviso-accesibilidad') && id && station !== undefined && fault) {
      const title = [plain(station), fault].filter(Boolean).join(': ');
      const lines = [...new Set([...inner.matchAll(/\balt="[^"]*?(\d+)\s*"/g)].map((m) => m[1]))].sort((a, b) => a - b);
      notices.push({ id: `access-${id}-${notices.filter((n) => n.id.startsWith(`access-${id}-`)).length}`, // a station can have several faults
        kind: 'access', lines, title, body: [title, ...address].join('. ') });
    } else { // a notice of another kind, or a lift section that changed: still a notice
      const body = plain(inner);
      notices.push({ id: `page-${notices.length}`, kind: null, lines: [], title: short(body), body });
    }
  }
  if (plain(region.replace(SECTION, ''))) throw Object.assign(new Error('text on the notices page that is not in a notice'), { loose: true });
  return { notices, allWorking };
}

export const metrovalenciaPage = {
  key: 'metrovalencia-page',
  network: 'metrovalencia',
  ttlMs: 10 * 60 * 1000,
  read: async (fetch) => {
    // A language whose template changed is left out while the others are used; loose text in any of them fails the source.
    const parsed = (await readAll(fetch, (l) => PAGE[l], 'text/html')).flatMap(([l, html]) => {
      try { return [[l, parsePage(html)]]; } catch (err) { if (err.loose) throw err; return []; }
    });
    if (!parsed.length) throw new Error('none of the notices pages could be read');
    // Spanish or Valencian says that every lift works: English words that in a way we do not know, so its sections of an unknown kind are no notice.
    const calm = parsed.some(([l, p]) => l !== 'en' && p.allWorking && !p.notices.length);
    const byId = new Map();
    for (const [l, { notices }] of parsed) for (const { title, body, ...n } of notices) {
      if (calm && l === 'en' && n.kind === null) continue;
      const e = byId.get(n.id) ?? { ...n, id: `metrovalencia-${n.id}`, start: null, end: null, texts: {}, link: PAGE.es };
      e.texts[l] = { title, body, link: PAGE[l] };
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
  return v ? titled(plain(v)) : null;
};

export const metrovalenciaFeed = {
  key: 'metrovalencia-feed',
  network: 'metrovalencia',
  ttlMs: 2 * 60 * 1000,
  // FGV answers in half a second or, for about 6% of requests, never (docs/fgv-api.md): the other languages do not wait long for it.
  read: async (fetch) => {
    const lists = (await readAll(fetch, FEED, 'application/json', 3000)).flatMap(([l, text]) => {
      try {
        const list = JSON.parse(text)?.incidencias;
        return Array.isArray(list) ? [[l, list]] : [];
      } catch { return []; }
    });
    if (!lists.length) throw new Error('no incidencias list');
    // Entries are paired across languages by `id` when every entry has one (unique in its list), else by position when the lists are equally
    // long, else each language stands alone: a wrong pair would put two incidents in one notice.
    const ids = lists.every(([, list]) => list.every((e) => e?.id != null) && new Set(list.map((e) => e.id)).size === list.length);
    const byPosition = !ids && lists.every(([, list]) => list.length === lists[0][1].length);
    const notices = new Map();
    for (const [l, list] of lists) list.forEach((e, i) => {
      const text = entryText(e);
      if (!text) console.warn(`service-status: metrovalencia incident not readable: ${JSON.stringify(e)?.slice(0, 500)}`);
      const key = ids ? e.id : byPosition ? i : `${l}-${i}`;
      const n = notices.get(key) ?? { id: `metrovalencia-feed-${ids ? e.id : byPosition ? (e?.id ?? i) : key}`, kind: 'disruption', lines: [], start: null, end: null, texts: {}, link: PAGE.es };
      n.texts[l] = { ...(text ?? { title: GENERIC[l] }), link: PAGE[l] };
      notices.set(key, n);
    });
    return uniqueIds([...notices.values()]);
  },
};
