import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createServiceStatus } from '../functions/service-status.js';
import { emt } from '../status-sources/emt.js';
import { noticeKind, networkStatus } from '../../src/utils/operatorNotices.js';

// A trimmed copy of EMT's status page of 2026-12-23 in both languages: the notices and the frame around them, the inline images cut out.
const read = (f) => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const ES = read('emt-es.html');
const CA = read('emt-ca.html');
const NOW = Date.parse('2026-12-23T10:00:00Z');

async function networkOf({ es = ES, ca = CA, now = NOW } = {}) {
  const fetch = vi.fn(async (url) => {
    const body = url.includes('/ca/') ? ca : es;
    return body instanceof Response ? body : new Response(body, { status: 200 });
  });
  const handler = createServiceStatus({ fetch, now: () => now, sources: [emt] });
  const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
  return { net: networks.emt, fetch };
}
const byTitle = (net, start) => net.notices.find((n) => n.texts.es?.title.startsWith(start) || n.texts.ca?.title.startsWith(start));
// A page with these notices (title, type, "Desde", "Hasta", lines) in the same markup.
const section = ({ title = 'T', type = 'incidencia', from = '01/01/2026', to = '', lines = ['Línea 04 - X'], href = 'https://www.emtvalencia.es/wp/ultima-hora/t/' }) => `<section class="estado-servicio">
<div class="estado-servicio-header"><img src="data:image/png;base64,AAAA" /><img class="estado-servicio-status" data-src="https://www.emtvalencia.es/wp/wp-content/themes/movedo-child/assets/emt_${type}_icon.png" />
<h2><a href="${href}">${title}</a></h2></div>
<div class="estado-servicio-fechas-estado"><span><strong>Desde:</strong> ${from}</span>${to ? `<span><strong>Hasta:</strong> ${to}</span>` : ''}</div>
<div class="estado-servicio-descripcion"><div class="estado-servicio-descripcion-corta"><div class="grve-container"><p>Texto</p></div></div></div>
<div class="estado-servicio-lineas">${lines.map((l) => `<img src="data:image/png;base64,AAAA" alt="${l}" />`).join('')}</div></section>`;
const page = (...sections) => `<html><div class="resultado-estados">${sections.join('')}<div class="paginacion-servicios"></div></div></html>`;

describe('EMT notices from the status page', () => {
  it('reads both pages in parallel, with a browser User-Agent, and shows each of the 21 notices once', async () => {
    const { net, fetch } = await networkOf();
    expect(fetch.mock.calls.map((c) => c[0]).sort()).toEqual([
      'https://www.emtvalencia.es/wp/ca/estat-del-servei/', 'https://www.emtvalencia.es/wp/estado-del-servicio/',
    ]);
    expect(fetch.mock.calls[0][1].headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
    expect(net.notices).toHaveLength(21);
    expect(new Set(net.notices.map((n) => n.id)).size).toBe(21);
  });

  it('gives a notice its kind, lines, dates, both texts and its link', async () => {
    const { net } = await networkOf();
    expect(byTitle(net, 'Modificación de recorrido de la línea 16')).toEqual({
      id: 'https://www.emtvalencia.es/wp/ultima-hora/modificacion-de-recorrido-de-la-linea-16-por-asfaltado-en-tavernes-blanques/',
      kind: 'incident',
      lines: ['16'],
      start: '2026-12-13T23:00:00.000Z', // 14 December, Madrid midnight
      end: null,
      texts: {
        es: { title: 'Modificación de recorrido de la línea 16 por asfaltado en Tavernes Blanques.', body: 'Consulta la información.', link: expect.stringMatching(/^https:\/\/www\.emtvalencia\.es\/wp\/ultima-hora\/modificacion-/) },
        ca: { title: 'Modificació de recorregut de la línia 16 per asfaltat en Tavernes Blanques.', body: 'Consulta la informació.', link: expect.stringMatching(/^https:\/\/www\.emtvalencia\.es\/wp\/ca\/ultima-hora\//) },
      },
      link: 'https://www.emtvalencia.es/wp/ultima-hora/modificacion-de-recorrido-de-la-linea-16-por-asfaltado-en-tavernes-blanques/',
    });
  });

  it('pairs the two languages although the pages order them differently, never a different notice', async () => {
    const { net } = await networkOf();
    expect(net.notices.every((n) => n.texts.es && n.texts.ca)).toBe(true);
    for (const n of net.notices) expect(n.texts.es.title.slice(0, 3)).not.toBe(''); // sanity
    const plan = byTitle(net, 'Plan de movilidad');
    expect(plan.texts.ca.title).toMatch(/^Pla de mobilitat/);
    expect(byTitle(net, 'Horarios de atención').texts.ca.title).toBe('Horaris d’atenció a la ciutadania en Nadal.');
  });

  it('shows a notice that has no partner alone, with its own language, and never pairs two notices that share a key', async () => {
    const a = section({ title: 'Uno', lines: ['Línea 04 - X'] });
    const b = section({ title: 'Dos', lines: ['Línea 04 - X'] });
    const c = section({ title: 'Tres', from: '02/01/2026' });
    const { net } = await networkOf({ es: page(a, b), ca: page(section({ title: 'Un' }), section({ title: 'Dos CA' }), c) });
    expect(net.notices.map((n) => Object.keys(n.texts).join())).toEqual(['es', 'es', 'ca', 'ca', 'ca']);
    const only = await networkOf({ es: page(a), ca: page(a.replace('>Uno<', '>Un<'), c) });
    expect(only.net.notices.map((n) => Object.keys(n.texts).join())).toEqual(['es,ca', 'ca']);
  });

  it('without the Valencian page the Spanish notices stand alone, and the reverse', async () => {
    const down = new Response('', { status: 503 });
    expect((await networkOf({ ca: down })).net.notices.map((n) => Object.keys(n.texts).join())).toEqual(Array(21).fill('es'));
    expect((await networkOf({ es: down })).net.notices.map((n) => Object.keys(n.texts).join())).toEqual(Array(21).fill('ca'));
    expect((await networkOf({ es: down, ca: down })).net.notices).toBeNull();
  });

  describe('kind', () => {
    it('is incident for incidencia and resolved for normalizacion', async () => {
      const { net } = await networkOf();
      expect(net.notices.map((n) => n.kind).filter(Boolean).sort()).toEqual(Array(5).fill('incident').concat('resolved'));
    });

    it('is left to the words for informacion, because 5 of the 15 are detours or changed lines that must not be folded away', async () => {
      const { net } = await networkOf();
      expect(net.notices.filter((n) => n.kind === null)).toHaveLength(15);
      const kind = (title) => noticeKind(byTitle(net, title));
      for (const t of ['La línea 35 modifica', 'EMT estrena nuevas', 'Nuevo recorrido provisional', 'Modificación de recorridos por mercados', 'Modificación de recorrido de la línea 24']) expect(kind(t)).toBe('change');
      for (const t of ['Recarga del Bono', 'Horarios de atención', 'Plan de movilidad']) expect(kind(t)).toBe('info');
      expect(kind('Normalización de paradas')).toBe('resolved');
      expect(net.notices.map(noticeKind)).not.toContain('disruption');
    });

    it('is null for a type EMT adds later', async () => {
      const { net } = await networkOf({ es: page(section({ type: 'cierre' })), ca: page() });
      expect(net.notices[0].kind).toBeNull();
    });
  });

  it('colours nothing: the lasting notices of 2020 and the older ones leave the mark at Active notices', async () => {
    const { net } = await networkOf();
    const status = networkStatus(net.notices, NOW);
    expect(status.level).toBe('active');
    expect(status.notices.filter((n) => n.group === 'older').length).toBeGreaterThanOrEqual(10);
  });

  describe('dates', () => {
    it('start at the beginning of the day and end at the end of the given day, Madrid time', async () => {
      const { net } = await networkOf({ es: page(section({ from: '24/12/2026', to: '01/01/2027' })), ca: page() });
      expect([net.notices[0].start, net.notices[0].end]).toEqual(['2026-12-23T23:00:00.000Z', '2027-01-01T22:59:59.999Z']);
    });

    it('follow the clock changes (summer time starts 2027-03-28, ends 2027-10-31)', async () => {
      const { net } = await networkOf({ es: page(section({ from: '28/03/2027', to: '28/03/2027' }), section({ from: '31/10/2027', to: '31/10/2027', lines: [] })), ca: page() });
      expect(net.notices.map((n) => [n.start, n.end])).toEqual([
        ['2027-03-27T23:00:00.000Z', '2027-03-28T21:59:59.999Z'], // a 23 hour day
        ['2027-10-30T22:00:00.000Z', '2027-10-31T22:59:59.999Z'], // a 25 hour day
      ]);
    });

    it('an impossible date (31/02, month 13) makes that notice a generic one, not a lost one', async () => {
      const { net } = await networkOf({ es: page(section({ from: '31/02/2026', title: 'Bad' }), section({ from: '01/13/2026', title: 'Worse' }), section({ title: 'Good' })), ca: page() });
      expect(net.notices.map((n) => [n.texts.es.title, n.kind, n.start])).toEqual([['Bad', null, null], ['Worse', null, null], ['Good', 'incident', expect.any(String)]]);
    });

    it('a notice that ends today is still in force and one that ended yesterday is not', async () => {
      const { net } = await networkOf({ es: page(section({ from: '01/12/2026', to: '23/12/2026', title: 'Today' }), section({ from: '01/12/2026', to: '22/12/2026', title: 'Ago' })), ca: page() });
      const shown = networkStatus(net.notices, NOW).notices.map((n) => n.texts.es.title);
      expect(shown).toEqual(['Today']);
    });
  });

  it('names the lines as the app does, so the chips get their colours', async () => {
    const { net } = await networkOf();
    expect(byTitle(net, 'Modificación de recorridos de las líneas 7').lines).toEqual(['7', '9', '51', '59', '60', '62', '73']);
    expect(byTitle(net, 'Parada suprimida de las líneas 60 y C3').lines).toEqual(['60', 'C3']);
    expect(byTitle(net, 'Dispositivo especial').lines).toHaveLength(43);
    expect(byTitle(net, 'Recarga').lines).toEqual([]);
    const night = await networkOf({ es: page(section({ lines: ['Línea N1 - X', 'Línea 99 - Y', 'Línea N1 - X'] })), ca: page() });
    expect(night.net.notices[0].lines).toEqual(['N1', '99']);
  });

  it('gives plain texts with their entities decoded, and only https links on emtvalencia.es', async () => {
    const { net } = await networkOf();
    expect(byTitle(net, 'Horarios de atención').texts.ca.title).toBe('Horaris d’atenció a la ciutadania en Nadal.');
    expect(JSON.stringify(net.notices)).not.toMatch(/&#|&nbsp;|<[a-z]/);
    for (const n of net.notices) expect(n.link).toMatch(/^https:\/\/www\.emtvalencia\.es\//);
    const bad = await networkOf({ es: page(section({ href: 'https://evil.example/emtvalencia.es/' }), section({ href: 'http://www.emtvalencia.es/x', title: 'Http' })), ca: page() });
    expect(bad.net.notices.map((n) => n.link)).toEqual([null, null]);
  });

  describe('a page that is not the status page', () => {
    it('gives No data, also when the frame is there but no notice can be read', async () => {
      for (const body of ['<html>Error</html>', ES.replace('class="paginacion-servicios"', ''), page('<section class="estado-servicio">   </section>')]) {
        expect((await networkOf({ es: body, ca: body })).net.notices).toBeNull();
      }
    });

    it('gives No data for a language whose section has no text at all, while the other language still shows', async () => {
      const { net } = await networkOf({ es: page('<section class="estado-servicio"><img src="x"></section>'), ca: page(section({ title: 'Un' })) });
      expect(net.notices.map((n) => Object.keys(n.texts).join())).toEqual(['ca']);
    });

    it('is an empty list, not No data, when the frame holds no notice at all', async () => {
      expect((await networkOf({ es: page(), ca: page() })).net.notices).toEqual([]);
    });
  });

  describe('nothing is dropped silently', () => {
    const generic = (n) => ({ kind: n.kind, lines: n.lines, start: n.start, end: n.end, title: Object.values(n.texts)[0].title, body: Object.values(n.texts)[0].body, langs: Object.keys(n.texts).join() });
    it('finds a section that has more classes', async () => {
      const { net } = await networkOf({ es: page(section({ title: 'A' }).replace('class="estado-servicio"', 'class="estado-servicio destacado"'), section({ title: 'B' }).replace('class="estado-servicio"', 'class="x  estado-servicio"')), ca: page() });
      expect(net.notices.map((n) => n.texts.es.title)).toEqual(['A', 'B']);
    });

    it('shows a section it cannot read with its text, no kind, dates or lines, and never pairs it', async () => {
      const odd = '<section class="estado-servicio"><h2><a href="https://www.emtvalencia.es/wp/x/">Corte total</a></h2><p>Servicio suspendido hoy</p></section>';
      const { net } = await networkOf({ es: page(odd), ca: page(odd) });
      expect(net.notices.map(generic)).toEqual([
        { kind: null, lines: [], start: null, end: null, title: 'Corte total', body: 'Corte total Servicio suspendido hoy', langs: 'es' },
        { kind: null, lines: [], start: null, end: null, title: 'Corte total', body: 'Corte total Servicio suspendido hoy', langs: 'ca' },
      ]);
      expect(net.notices.map((n) => n.link)).toEqual(Array(2).fill('https://www.emtvalencia.es/wp/x/'));
      expect(new Set(net.notices.map((n) => n.id)).size).toBe(2);
    });

    it('takes the text of a section without a title for its title', async () => {
      const { net } = await networkOf({ es: page('<section class="estado-servicio">Obras en la plaza</section>'), ca: page() });
      expect(net.notices[0].texts.es).toMatchObject({ title: 'Obras en la plaza', body: 'Obras en la plaza' });
    });

    it('does not let an unclosed section take the notices after it', async () => {
      const { net } = await networkOf({ es: page(section({ title: 'One' }).replace('</section>', ''), section({ title: 'Two' })), ca: page() });
      expect(net.notices.map((n) => [n.texts.es.title, n.lines])).toEqual([['One', ['4']], ['Two', ['4']]]);
    });

    it('keeps two notices with the same link apart', async () => {
      const { net } = await networkOf({ es: page(section({ title: 'A' }), section({ title: 'B', from: '02/01/2026' })), ca: page() });
      expect(new Set(net.notices.map((n) => n.id)).size).toBe(2);
    });

    it('decodes &amp; in a link', async () => {
      const { net } = await networkOf({ es: page(section({ href: 'https://www.emtvalencia.es/wp/?a=1&amp;b=2' })), ca: page() });
      expect(net.notices[0].link).toBe('https://www.emtvalencia.es/wp/?a=1&b=2');
    });

    it('cuts a long title at a word and keeps all of it in the body', async () => {
      const title = `Modificación de recorrido ${'por obras en la avenida '.repeat(5)}fin`;
      const { net } = await networkOf({ es: page(section({ title })), ca: page() });
      const { texts } = net.notices[0];
      expect(texts.es.title.length).toBeLessThanOrEqual(91);
      expect(texts.es.title).toMatch(/…$/);
      expect(texts.es.body).toBe(`${title} Texto`);
    });
  });

  it('keeps the whole answer under 60 KB', async () => {
    const { net } = await networkOf();
    expect(JSON.stringify({ networks: { emt: net } }).length).toBeLessThan(60_000);
  });
});
