import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage, parseAlerts } from '../status-sources/metrovalencia.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const LANG = { es: 'es', ca: 'ca', en: 'en' };
// `answers` maps a language to its body (or to a Response); a missing language is a 404.
const fakeFetch = (answers) => vi.fn(async (url) => {
  const lang = Object.keys(LANG).find((l) => new URL(url).pathname.split('/').includes(l));
  const a = answers[lang];
  return a instanceof Response ? a : a == null ? new Response('', { status: 404 }) : new Response(a);
});
const pages = (over = {}) => ({ es: fx('metrovalencia-es.html'), ca: fx('metrovalencia-ca.html'), en: fx('metrovalencia-en.html'), ...over });
const feeds = (body) => ({ es: body, ca: body, en: body });

describe('Metrovalencia notices page', () => {
  it('is one source of the network, read every 10 minutes', () => {
    expect(metrovalenciaPage).toMatchObject({ key: 'metrovalencia-page', network: 'metrovalencia', ttlMs: 600000 });
  });

  it('gives the broken lift as one access notice in three languages, with station, lines and fault', async () => {
    const f = fakeFetch(pages());
    const [n, ...rest] = await metrovalenciaPage.read(f);
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ id: 'metrovalencia-access-28-0', kind: 'access', lines: ['1', '2'], start: null, end: null });
    expect(n.texts.es.title).toBe('Beniferri: Avería en ascensor');
    expect(n.texts.ca.title).toBe('Beniferri: Avaria en ascensor');
    expect(n.texts.en.title).toBe('Beniferri: Elevator failure');
    expect(n.texts.en.body).toBe('Beniferri: Elevator failure. Acceso Av de las Cortes Valencianas, 35');
    expect(n.link).toBe('https://www.metrovalencia.es/es/avisos-e-incidencias/');
    expect(f).toHaveBeenCalledTimes(3);
    for (const [, init] of f.mock.calls) expect(init.headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
  });

  it('gives an empty list for the expected page without notices', async () => {
    expect(await metrovalenciaPage.read(fakeFetch(pages({ es: fx('metrovalencia-empty.html'), ca: fx('metrovalencia-empty.html'), en: fx('metrovalencia-empty.html') })))).toEqual([]);
  });

  it('throws when no language has the expected page, never an empty list', async () => {
    const changed = fx('metrovalencia-changed.html');
    await expect(metrovalenciaPage.read(fakeFetch({ es: changed, ca: changed, en: changed }))).rejects.toThrow();
    await expect(metrovalenciaPage.read(fakeFetch({ es: changed }))).rejects.toThrow();
  });

  it('uses the languages that parse when another has a changed page, and shows a fault that only Valencian has', async () => {
    const changed = fx('metrovalencia-changed.html');
    const [n] = await metrovalenciaPage.read(fakeFetch(pages({ es: changed })));
    expect(Object.keys(n.texts)).toEqual(['ca', 'en']);
    const [m] = await metrovalenciaPage.read(fakeFetch(pages({ es: fx('metrovalencia-empty.html') })));
    expect(m.texts.ca.title).toBe('Beniferri: Avaria en ascensor');
  });

  it('gives each language its own link', async () => {
    const [n] = await metrovalenciaPage.read(fakeFetch(pages()));
    expect(n.texts.ca.link).toBe('https://www.metrovalencia.es/ca/avisos-i-incidencies/');
    expect(n.texts.en.link).toBe('https://www.metrovalencia.es/en/service-updates/');
  });

  it('is empty when the page says that every lift works (archived pages of 2024), in whatever words English has', async () => {
    const [es, ca] = [fx('metrovalencia-all-working-es.html'), fx('metrovalencia-all-working-ca.html')];
    expect(es).toContain('Todos los ascensores en funcionamiento.');
    const en = es.replace('Todos los ascensores en funcionamiento.', 'Lifts are fine');
    expect(await metrovalenciaPage.read(fakeFetch({ es, ca, en }))).toEqual([]);
    expect(await metrovalenciaPage.read(fakeFetch({ ca }))).toEqual([]);
    // an English fault is still shown: only a section of unknown kind is left out
    const enFault = fx('metrovalencia-en.html');
    expect((await metrovalenciaPage.read(fakeFetch({ es, en: enFault }))).map((n) => n.kind)).toEqual(['access']);
    const broken = es.replace('Todos los ascensores en funcionamiento.', 'Todos los ascensores fuera de servicio');
    expect(await metrovalenciaPage.read(fakeFetch({ es: broken }))).toHaveLength(1);
  });

  it('keeps every fault of one station (archived page of 2025-09-13)', async () => {
    const page = fx('metrovalencia-three-faults.html');
    const out = await metrovalenciaPage.read(fakeFetch({ es: page, ca: page, en: page }));
    expect(out.map((n) => n.texts.en.body)).toEqual([
      'Aragó: Avería en ascensor. Andén destino Marítim', 'Aragó: Avería en ascensor. Acceso Av de Aragón, 32', 'Aragó: Avería en ascensor. Andén destino Aeroport / Torrent Avinguda']);
    expect(new Set(out.map((n) => n.id)).size).toBe(3);
  });

  it('goes on with the languages that answer, and fails when none does', async () => {
    const [n] = await metrovalenciaPage.read(fakeFetch(pages({ ca: undefined, en: new Response('x', { status: 500 }) })));
    expect(Object.keys(n.texts)).toEqual(['es']);
    await expect(metrovalenciaPage.read(fakeFetch({}))).rejects.toThrow();
  });

  it('decodes entities into plain text', async () => {
    const html = fx('metrovalencia-es.html').replace('Beniferri</p>', 'Alameda &amp; Pl. Espa&#241;a</p>').replace('Avería en ascensor', 'Avería &lt;ascensor&gt;');
    const [n] = await metrovalenciaPage.read(fakeFetch(pages({ es: html })));
    expect(n.texts.es.title).toBe('Alameda & Pl. España: Avería <ascensor>');
  });

  it('shows a section it does not know as a notice, and fails on loose text', async () => {
    const other = '<section class="linea--aviso-obras"><p>Obras en la estación</p><p>Pl. Espa&#241;a</p></section>';
    const withOther = (h) => h.replace('<section class="linea--aviso-accesibilidad">', `${other}<section class="linea--aviso-accesibilidad">`);
    const out = await metrovalenciaPage.read(fakeFetch(pages({ es: withOther(fx('metrovalencia-es.html')) })));
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: null, lines: [] });
    expect(out[0].texts.es.body).toBe('Obras en la estación Pl. España');
    const loose = fx('metrovalencia-es.html').replace('<div class="row">', '<div class="row"><p>Servicio interrumpido</p>');
    await expect(metrovalenciaPage.read(fakeFetch(pages({ es: loose })))).rejects.toThrow();
    await expect(metrovalenciaPage.read(fakeFetch(pages({ en: loose })))).rejects.toThrow(); // loose text in one language fails the source
  });

  it('keeps a lift of a station not named in every language', async () => {
    const ca = fx('metrovalencia-ca.html').replace('data-estacion="28"', 'data-estacion="99"');
    const out = await metrovalenciaPage.read(fakeFetch(pages({ ca })));
    expect(out.map((n) => n.id).sort()).toEqual(['metrovalencia-access-28-0', 'metrovalencia-access-99-0']);
  });
});

describe('Metrovalencia incident feed', () => {
  const real = fx('fgv-incidents.json'); // 2026-12-26: line 10 (tram) running late
  const tr = (id, locale, titulo, descripcion = '') => ({ incidencia_id: id, locale, titulo, descripcion });
  const feed = (incidencias, incidencias_translations = []) => JSON.stringify({ incidencias, incidencias_translations });
  // Each language URL answers its own body; `answers` maps es, ca, en.
  const answers = (es, ca = es, en = es) => ({ es, ca, en });

  it('is one source of the network, read every 2 minutes', () => {
    expect(metrovalenciaFeed).toMatchObject({ key: 'metrovalencia-feed', network: 'metrovalencia', ttlMs: 120000 });
  });

  it('reads an empty list as no notices, in es, ca and en', async () => {
    const f = fakeFetch(feeds('{"incidencias":[],"incidencias_translations":[]}'));
    expect(await metrovalenciaFeed.read(f)).toEqual([]);
    expect(f.mock.calls.map(([u]) => u)).toEqual(['es', 'ca', 'en'].map((l) => `https://www.fgv.es/fgv/app/${l}/api/v1/V/incidencias`));
  });

  it('gives the real incident as a disruption of line 10 with its three texts, the home page as link, and no start', async () => {
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(real)));
    expect(out).toEqual([{
      id: 'metrovalencia-feed-11913507', kind: 'disruption', lines: ['10'], start: null, end: null, link: 'https://www.metrovalencia.es/es/',
      texts: {
        es: { title: 'Los tranvías pueden circular con retraso. Disculpen las molestias.', body: '', link: 'https://www.metrovalencia.es/es/' },
        ca: { title: 'Els tramvies poden circular amb retard. Disculpeu les molèsties.', body: '', link: 'https://www.metrovalencia.es/ca/' },
        en: { title: 'Trams may be running late. Sorry for the inconvenience.', body: '', link: 'https://www.metrovalencia.es/en/' },
      },
    }]);
  });

  it('puts the title first and the description in the body, and cuts a long text at a word with all of it in the body', async () => {
    const long = 'palabra '.repeat(20).trim();
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(feed([{ id: 1 }, { id: 2 }], [tr(1, 'ES', 'Línea 3', 'Sin servicio'), tr(2, 'ES', '', long)]))));
    expect(out[0].texts.es).toMatchObject({ title: 'Línea 3', body: 'Sin servicio' });
    expect(out[1].texts.es.title).toMatch(/palabra…$/);
    expect(out[1].texts.es.body).toBe(long);
  });

  it('maps FGV line ids 42..50 to lines 1..9 and 57 to line 10, and an unknown id to no line', async () => {
    const list = [42, 44, 50, 57, 51, 99, null].map((linea_id, i) => ({ id: i + 1, linea_id }));
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(feed(list, list.map((e) => tr(e.id, 'ES', 'x'))))));
    expect(out.map((n) => n.lines)).toEqual([['1'], ['3'], ['9'], ['10'], [], [], []]);
  });

  it('uses the one answer with most entries, and never pairs entries of two answers (FGV renews the id every 5 minutes)', async () => {
    const mk = (id) => feed([{ id, linea_id: 57 }], [tr(id, 'ES', `es ${id}`), tr(id, 'CA', `ca ${id}`), tr(id, 'EN', `en ${id}`)]);
    const empty = feed([], []); // caught between the delete and the create
    const out = await metrovalenciaFeed.read(fakeFetch(answers(mk(1), mk(2), empty)));
    expect(out).toHaveLength(1);
    expect(out[0].texts.en.title).toBe('en 1'); // the first of equally long answers, and all three languages from it
    expect(out[0].texts.ca.title).toBe('ca 1');
    const two = feed([{ id: 5 }, { id: 6 }], [tr(5, 'ES', 'a'), tr(6, 'ES', 'b')]);
    expect((await metrovalenciaFeed.read(fakeFetch(answers(mk(1), two, empty)))).map((n) => n.texts.es.title)).toEqual(['a', 'b']);
    expect(await metrovalenciaFeed.read(fakeFetch(answers(empty, '<html>', '')))).toEqual([]);
  });

  it('falls back to the entry’s own text when it has no translation, then to the generic title with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(feed([{ id: 1, titulo: 'Propio' }, { id: 2, x: { y: 1 } }], [tr(1, 'EN', 'English only')]))));
    expect(out[0].texts.es.title).toBe('Propio');
    expect(out[0].texts.en.title).toBe('English only');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].join(' ')).toContain('"x"');
    expect(Object.fromEntries(Object.entries(out[1].texts).map(([l, t]) => [l, t.title]))).toEqual({ es: 'Incidencia', ca: 'Incidència', en: 'Incident' });
    expect(out[1]).toMatchObject({ kind: 'disruption', link: 'https://www.metrovalencia.es/es/' });
    warn.mockRestore();
  });

  it('fails when no answer has an incidencias list or is JSON, and uses the readable one when another fails', async () => {
    await expect(metrovalenciaFeed.read(fakeFetch(feeds('{"error":"x"}')))).rejects.toThrow();
    await expect(metrovalenciaFeed.read(fakeFetch(feeds('<html>')))).rejects.toThrow();
    await expect(metrovalenciaFeed.read(fakeFetch({}))).rejects.toThrow();
    expect(await metrovalenciaFeed.read(fakeFetch({ es: '<html>', ca: real }))).toHaveLength(1);
  });

  it('gives two entries with the same id different ids', async () => {
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(feed([{ id: 1 }, { id: 1 }], [tr(1, 'ES', 'Uno')]))));
    expect(new Set(out.map((n) => n.id)).size).toBe(2);
  });
});

describe('Metrovalencia home page list', () => {
  const body = (l) => fx(`metrovalencia-alerts-${l}.json`);
  // The ajax answer has no language in its address: the language is in the form's `data`.
  const ajax = (answers) => vi.fn(async (url, init) => {
    const lang = new URLSearchParams(new URLSearchParams(init.body).get('data')).get('lang');
    const a = answers[lang];
    return a == null ? new Response('', { status: 500 }) : new Response(a);
  });
  const all = { es: body('es'), ca: body('ca'), en: body('en') };
  const withItems = (priority, rest) => JSON.stringify({ htmlAlertasPrioritarias: priority, htmlAlertas: rest });
  const li = (title, cat = 'x', extra = '') => `<li class="lista-avisos__item" data-categoria="${cat}"><h2 class="aviso-title">${title}</h2>${extra}</li>`;

  it('is one source of the network, read every 2 minutes', () => {
    expect(metrovalenciaAlerts).toMatchObject({ key: 'metrovalencia-alerts', network: 'metrovalencia', ttlMs: 120000 });
  });

  it('posts the form with the inner query as one value, as the browser does', async () => {
    const f = ajax(all);
    await metrovalenciaAlerts.read(f);
    expect(f).toHaveBeenCalledTimes(3);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('action=formularios_ajax&data=action%3Dcomprobar-usuario%26lang%3Des');
    expect(init.headers).toMatchObject({ 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(init.headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
  });

  it('reads the real incident and the special service, in three languages, with lines, links and kinds', async () => {
    const [incident, service] = await metrovalenciaAlerts.read(ajax(all));
    expect(incident).toMatchObject({ id: 'metrovalencia-alert-0', kind: 'disruption', lines: ['10'], start: null, end: null });
    expect(incident.texts.es.title).toBe('Los tranvías pueden circular con retraso. Disculpen las molestias.');
    expect(incident.texts.en.title).toBe('Trams may be running late. Sorry for the inconvenience.');
    expect(incident.texts.ca.link).toBe('https://www.metrovalencia.es/ca/'); // no link in the item: the home page of the language
    expect(service).toMatchObject({ kind: null, lines: ['4'], link: 'https://www.metrovalencia.es/es/consulta-de-horarios-y-planificador/' });
    expect(service.texts.es.title).toMatch(/^Servicio a Fira València del 26 de diciembre/);
    expect(service.texts.en.link).toBe('https://www.metrovalencia.es/en/timetables-journeys/');
  });

  it('skips the empty item, takes the whole text of an item with no title, and links only to Metrovalencia', async () => {
    const rest = `<div class="lista-avisos__header"><span class="js-avisos-count">(2)</span></div>
      <li class="lista-avisos__item lista-avisos__item--empty">No hay avisos</li>
      <li class="lista-avisos__item" data-categoria="obras"><p>Obras en   Alameda</p></li>
      ${li('Con enlace malo', 'obras', '<a class="lista-avisos__link-text" href="https://evil.example/x">aquí</a>')}`;
    const f = ajax({ es: withItems('', rest) });
    const out = await metrovalenciaAlerts.read(f);
    expect(out.map((n) => n.texts.es.title)).toEqual(['Obras en Alameda', 'Con enlace malo']);
    expect(out[1].link).toBe('https://www.metrovalencia.es/es/');
    expect(out.partial).toBeUndefined();
  });

  it('says partial when the page counts more notices than were read', async () => {
    const rest = `<span class="js-avisos-count">(3)</span>${li('Uno')}${li('Dos')}`;
    const out = await metrovalenciaAlerts.read(ajax({ es: withItems('', rest) }));
    expect(out.partial).toBe(true);
    expect(out.notices).toHaveLength(2);
  });

  it('pairs languages by position when the lists are equally long, else uses the longest alone', async () => {
    const list = (...t) => withItems('', t.map((x) => li(x)).join(''));
    const paired = await metrovalenciaAlerts.read(ajax({ es: list('Uno', 'Dos'), ca: list('Un', 'Dues'), en: list('One', 'Two') }));
    expect(paired.map((n) => Object.keys(n.texts).join())).toEqual(['es,ca,en', 'es,ca,en']);
    expect(paired[1].texts.ca.title).toBe('Dues');
    const uneven = await metrovalenciaAlerts.read(ajax({ es: list('Uno', 'Dos'), ca: list('Un'), en: list('One') }));
    expect(uneven.map((n) => Object.keys(n.texts).join())).toEqual(['es', 'es']);
  });

  it('uses the languages that answer, and throws when none gives the expected answer', async () => {
    const out = await metrovalenciaAlerts.read(ajax({ ca: body('ca'), en: '{"htmlAlertas":1,"htmlAlertasPrioritarias":""}' }));
    expect(Object.keys(out[0].texts)).toEqual(['ca']);
    await expect(metrovalenciaAlerts.read(ajax({}))).rejects.toThrow();
    await expect(metrovalenciaAlerts.read(ajax({ es: '<html>', ca: '{"htmlAlertas":"x"}', en: '{}' }))).rejects.toThrow();
  });

  it('parseAlerts throws unless both parts are strings', () => {
    expect(() => parseAlerts('{"htmlAlertas":"","htmlAlertasPrioritarias":null}', 'es')).toThrow();
    expect(parseAlerts('{"htmlAlertas":"","htmlAlertasPrioritarias":""}', 'es')).toEqual({ items: [], partial: false });
  });
});

describe('Metrovalencia in the route', () => {
  it('answers partial when the page cannot be read, and the feed still shows', async () => {
    const fetch = vi.fn(async (url) => (String(url).includes('fgv.es') ? new Response('{"incidencias":[]}') : new Response('<html>changed</html>', { status: String(url).includes('ajax') ? 500 : 200 })));
    const { createServiceStatus } = await import('../functions/service-status.js');
    const handler = createServiceStatus({ fetch, sources: [metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    expect(networks.metrovalencia).toMatchObject({ notices: [], partial: true });
  });

  it('shows the incident once although the feed and the home page both carry it', async () => {
    const fetch = vi.fn(async (url) => (String(url).includes('fgv.es') ? new Response(fx('fgv-incidents.json'))
      : String(url).includes('ajax') ? new Response(fx('metrovalencia-alerts-es.json')) : new Response(fx('metrovalencia-empty.html'))));
    const { createServiceStatus } = await import('../functions/service-status.js');
    const handler = createServiceStatus({ fetch, sources: [metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage], cache: null });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    expect(networks.metrovalencia.notices.map((n) => n.id)).toEqual(['metrovalencia-feed-11913507', 'metrovalencia-alert-1']);
  });
});
