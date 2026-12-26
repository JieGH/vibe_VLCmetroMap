// Metrovalencia's notices (#294): FGV's incident feed, the list on Metrovalencia's home page and its lift notices page, each read in es, ca and en.
// The languages that answer are enough: a notice must not stay hidden because its translation could not be read.
import { decode, plain, short, uniqueIds, titled, readAll, pairLists, LANGS } from './text.js';

export { LANGS };
// Only the home page shows service incidents; the notices page lists lifts only.
export const HOME = { es: 'https://www.metrovalencia.es/es/', ca: 'https://www.metrovalencia.es/ca/', en: 'https://www.metrovalencia.es/en/' };
export const PAGE = { es: 'https://www.metrovalencia.es/es/avisos-e-incidencias/', ca: 'https://www.metrovalencia.es/ca/avisos-i-incidencies/', en: 'https://www.metrovalencia.es/en/service-updates/' };
export const FEED = (l) => `https://www.fgv.es/fgv/app/${l}/api/v1/V/incidencias`;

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

// FGV's own line ids (its `lineas` endpoint, 2026-12-26): 42..50 are lines 1..9 and 57 is line 10. An id not here gives no line.
const LINE_OF = { 57: '10', ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [42 + i, String(i + 1)])) };
const GENERIC = { es: 'Incidencia', ca: 'Incidència', en: 'Incident' };
// An entry's own text, for an entry the translations do not cover.
const ownText = (e) => {
  const v = typeof e === 'string' ? e : ['titulo', 'descripcion'].map((k) => e?.[k]).find((x) => typeof x === 'string' && plain(x));
  return v ? titled(plain(v)) : null;
};

export const metrovalenciaFeed = {
  key: 'metrovalencia-feed',
  network: 'metrovalencia',
  ttlMs: 2 * 60 * 1000,
  // FGV answers in half a second or, for about 6% of requests, never (docs/fgv-api.md): the other languages do not wait long for it.
  // Every URL gives the same content with all three translations, so one answer is used: the readable one with most entries. FGV deletes and
  // recreates an incident with a new id about every 5 minutes, so entries of two answers could not be paired, and one answer may be caught empty.
  read: async (fetch) => {
    const answers = (await readAll(fetch, FEED, 'application/json', 3000)).flatMap(([, text]) => {
      try {
        const body = JSON.parse(text);
        return Array.isArray(body?.incidencias) ? [body] : [];
      } catch { return []; }
    });
    if (!answers.length) throw new Error('no incidencias list');
    const { incidencias, incidencias_translations: all } = answers.reduce((a, b) => (b.incidencias.length > a.incidencias.length ? b : a));
    const notices = incidencias.map((e, i) => {
      const own = ownText(e);
      const texts = {};
      for (const l of LANGS) {
        const tr = Array.isArray(all) ? all.find((t) => t?.incidencia_id === e?.id && String(t.locale).toUpperCase() === l.toUpperCase()) : null;
        const [head, rest] = [tr?.titulo, tr?.descripcion].map((x) => (typeof x === 'string' ? plain(x) : ''));
        texts[l] = { ...((head || rest) ? titled(head || rest, head ? rest : '') : own ?? { title: GENERIC[l] }), link: HOME[l] };
      }
      if (LANGS.every((l) => texts[l].title === GENERIC[l])) console.warn(`service-status: metrovalencia incident not readable: ${JSON.stringify(e)?.slice(0, 500)}`);
      // No `start`: created_at is renewed every 5 minutes with the entry, so it is not when the incident began.
      return { id: `metrovalencia-feed-${e?.id ?? i}`, kind: 'disruption', lines: LINE_OF[e?.linea_id] ? [LINE_OF[e.linea_id]] : [], start: null, end: null, texts, link: HOME.es };
    });
    return uniqueIds(notices);
  },
};

// The home page's own list of notices (an AJAX answer with two HTML parts): the incidents and the other notices of interest.
export const AJAX = 'https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php';
const onMetrovalencia = (href) => { try { const u = new URL(href); return u.protocol === 'https:' && (u.hostname === 'metrovalencia.es' || u.hostname.endsWith('.metrovalencia.es')); } catch { return false; } };

/** The notices of one language's answer, and whether the page's own count says there are more than were read. Throws when it is not the expected answer. */
export function parseAlerts(text, lang) {
  const { htmlAlertasPrioritarias: first, htmlAlertas: rest } = JSON.parse(text) ?? {};
  if (typeof first !== 'string' || typeof rest !== 'string') throw new Error('not the notices answer');
  const items = (html) => [...html.matchAll(/<li\b([^<>]*)>([\s\S]*?)<\/li>/g)].flatMap(([, attrs, inner]) => {
    const classes = /\bclass="([^"]*)"/.exec(attrs)?.[1].split(/\s+/) ?? [];
    if (!classes.includes('lista-avisos__item') || classes.includes('lista-avisos__item--empty')) return [];
    const title = /<h2\b[^<>]*\baviso-title\b[^<>]*>([\s\S]*?)<\/h2>/.exec(inner)?.[1];
    const body = plain(title ?? inner);
    if (!body) return [];
    const anchor = /<a\b[^<>]*\blista-avisos__link-text\b[^<>]*>/.exec(inner)?.[0];
    const href = anchor && decode(/\bhref="([^"]*)"/.exec(anchor)?.[1] ?? '');
    return [{
      kind: /data-categoria="([^"]*)"/.exec(attrs)?.[1] === 'incidencia' ? 'disruption' : null,
      lines: [...new Set([...inner.matchAll(/src="[^"]*icono--linea-(\d+)/g)].map((m) => m[1]))].sort((a, b) => a - b),
      ...titled(body),
      link: href && onMetrovalencia(href) ? href : HOME[lang],
    }];
  });
  const read = items(rest);
  const count = Number(/js-avisos-count[^<>]*>\s*\((\d+)\)/.exec(rest)?.[1]);
  return { items: [...items(first), ...read], partial: count > read.length };
}

export const metrovalenciaAlerts = {
  key: 'metrovalencia-alerts',
  network: 'metrovalencia',
  ttlMs: 2 * 60 * 1000,
  read: async (fetch) => {
    // `data` is one value: an inner query string, so its own "&" and "=" are encoded.
    const post = (l) => new URLSearchParams({ action: 'formularios_ajax', data: `action=comprobar-usuario&lang=${l}` }).toString();
    const parsed = (await readAll(fetch, () => AJAX, 'application/json', 7000, post)).flatMap(([l, text]) => {
      try { return [[l, parseAlerts(text, l)]]; } catch { return []; }
    });
    if (!parsed.length) throw new Error('none of the notices answers could be read');
    const notices = pairLists(parsed.map(([l, p]) => [l, p.items])).map((group, i) => {
      const [first] = Object.values(group);
      return {
        id: `metrovalencia-alert-${i}`, kind: first.kind, lines: first.lines, start: null, end: null,
        texts: Object.fromEntries(Object.entries(group).map(([l, { title, body, link }]) => [l, { title, body, link }])),
        link: (group.es ?? first).link,
      };
    });
    const out = uniqueIds(notices);
    return parsed.some(([, p]) => p.partial) ? { notices: out, partial: true } : out;
  },
};
