import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { metrovalenciaFeed, metrovalenciaPage } from '../status-sources/metrovalencia.js';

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
    expect(n).toMatchObject({ id: 'metrovalencia-access-28', kind: 'access', lines: ['2', '1'], start: null, end: null });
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

  it('throws on a changed page, never an empty list', async () => {
    await expect(metrovalenciaPage.read(fakeFetch(pages({ es: fx('metrovalencia-changed.html') })))).rejects.toThrow();
  });

  it('fails when one language fails', async () => {
    await expect(metrovalenciaPage.read(fakeFetch(pages({ ca: undefined })))).rejects.toThrow();
    await expect(metrovalenciaPage.read(fakeFetch(pages({ en: new Response('x', { status: 500 }) })))).rejects.toThrow();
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
  });

  it('keeps a lift of a station not named in every language', async () => {
    const ca = fx('metrovalencia-ca.html').replace('data-estacion="28"', 'data-estacion="99"');
    const out = await metrovalenciaPage.read(fakeFetch(pages({ ca })));
    expect(out.map((n) => n.id).sort()).toEqual(['metrovalencia-access-28', 'metrovalencia-access-99']);
  });
});

describe('Metrovalencia incident feed', () => {
  it('is one source of the network, read every 2 minutes', () => {
    expect(metrovalenciaFeed).toMatchObject({ key: 'metrovalencia-feed', network: 'metrovalencia', ttlMs: 120000 });
  });

  it('reads an empty list as no notices, in es, ca and en', async () => {
    const f = fakeFetch(feeds('{"incidencias":[],"incidencias_translations":[]}'));
    expect(await metrovalenciaFeed.read(f)).toEqual([]);
    expect(f.mock.calls.map(([u]) => u)).toEqual(['es', 'ca', 'en'].map((l) => `https://www.fgv.es/fgv/app/${l}/api/v1/V/incidencias`));
  });

  it('counts any entry as a disruption, with a text only when it holds one', async () => {
    const entry = { id: 7, titulo: 'Línea 3 interrumpida', lineas: ['L3'] };
    const out = await metrovalenciaFeed.read(fakeFetch({
      es: JSON.stringify({ incidencias: [entry] }),
      ca: JSON.stringify({ incidencias: [{ ...entry, titulo: 'Línia 3 interrompuda' }] }),
      en: JSON.stringify({ incidencias: [{ ...entry, titulo: 'Line 3 suspended' }] }),
    }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'disruption', link: 'https://www.metrovalencia.es/es/avisos-e-incidencias/' });
    expect(out[0].texts.en.title).toBe('Line 3 suspended');
  });

  it('shows Incidencia with the official link for an entry that has no readable text, and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const out = await metrovalenciaFeed.read(fakeFetch(feeds(JSON.stringify({ incidencias: [{ x: { y: 1 } }] }))));
    expect(out[0]).toMatchObject({ kind: 'disruption', link: 'https://www.metrovalencia.es/es/avisos-e-incidencias/' });
    expect(out[0].texts).toEqual({ es: { title: 'Incidencia' }, ca: { title: 'Incidència' }, en: { title: 'Incident' } });
    expect(warn.mock.calls[0].join(' ')).toContain('"x"');
    warn.mockRestore();
  });

  it('fails when the answer has no incidencias list or is not JSON', async () => {
    await expect(metrovalenciaFeed.read(fakeFetch(feeds('{"error":"x"}')))).rejects.toThrow();
    await expect(metrovalenciaFeed.read(fakeFetch(feeds('<html>')))).rejects.toThrow();
    await expect(metrovalenciaFeed.read(fakeFetch({ es: '{"incidencias":[]}', ca: '{"incidencias":[]}' }))).rejects.toThrow();
  });
});

describe('Metrovalencia in the route', () => {
  it('answers partial when the page cannot be read, and the feed still shows', async () => {
    const fetch = vi.fn(async (url) => (String(url).includes('fgv.es') ? new Response('{"incidencias":[]}') : new Response('<html>changed</html>')));
    const { createServiceStatus } = await import('../functions/service-status.js');
    const handler = createServiceStatus({ fetch, sources: [metrovalenciaFeed, metrovalenciaPage] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    expect(networks.metrovalencia).toMatchObject({ notices: [], partial: true });
  });
});
