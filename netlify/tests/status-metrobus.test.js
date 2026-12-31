import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createServiceStatus } from '../functions/service-status.js';
import { metrobus, parseMetgo } from '../status-sources/metrobus.js';
import LINES from '../../src/data/metrobus/lines.json' with { type: 'json' };
import { noticeKind } from '../../src/utils/operatorNotices.js';

// A trimmed copy of https://metgovalencia.com/avisos-de-lineas/ of 2026-12-23: the menu, the list and a cookie banner.
const page = fs.readFileSync(new URL('./fixtures/metrobus-avisos.html', import.meta.url), 'utf8');
const html = (status = 200) => (body) => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });

const ALL = LINES.map(l => l.shortName);

async function networkOf(body, status = 200) {
  const fetch = vi.fn(async () => html(status)(body));
  const handler = createServiceStatus({ fetch, now: () => Date.parse('2026-12-23T10:00:00Z'), sources: [metrobus] });
  const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
  return { net: networks.metrobus, fetch };
}

describe('MetroBus notices from Met Go', () => {
  it('reads one notice per button of the list, not the menu or the cookie banner', async () => {
    const { net, fetch } = await networkOf(page);
    expect(fetch.mock.calls[0][0]).toBe('https://metgovalencia.com/avisos-de-lineas/');
    expect(fetch.mock.calls[0][1].headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
    expect(net.notices.map(n => n.texts.es.title)).toEqual([
      'Paradas en el entorno de la calle Bailén',
      'Paradas de subida en el entorno de la plaza España y GV Fernando el Católico',
      'Horarios de Navidad',
      'Horario especial líneas 136 para el 23 de diciembre',
      'Desvíos por obras en Pobla de Farnals',
      'Desvío de las líneas 130B, 136C y 140N a su paso por Burjassot',
    ]);
  });

  it('gives each notice Spanish only, a stable id, no dates and an https link on metgovalencia.com', async () => {
    const { net } = await networkOf(page);
    const again = (await networkOf(page)).net;
    expect(net.notices.map(n => n.id)).toEqual(again.notices.map(n => n.id));
    expect(new Set(net.notices.map(n => n.id)).size).toBe(6);
    for (const n of net.notices) {
      expect(Object.keys(n.texts)).toEqual(['es']);
      expect([n.start, n.end]).toEqual([null, null]);
      expect(n.link).toMatch(/^https:\/\/metgovalencia\.com\/wp-content\/uploads\/.+\.pdf$/);
    }
  });

  it('takes the lines a title names, and no year, date or number that is not a line', async () => {
    const { net } = await networkOf(page);
    expect(net.notices.map(n => n.lines)).toEqual([[], [], ALL, ['136A', '136B', '136C'], [], ['130B', '136C', '140N']]);
    const one = (title) => parseMetgo(page.replace('Horarios de Navidad', title)).notices[2].lines;
    expect(one('Desvío de las líneas 130B y 136C por la CV-35 en 2026')).toEqual(['130B', '136C']);
    expect(one('Línea 111: parada 1234 suprimida el 23/12/2026')).toEqual(['111']);
    expect(one('Obras en la CV-35, parada 680 y año 2026')).toEqual([]);
  });

  it('takes the timetable of a season for the special one of every line (#526)', async () => {
    const { net } = await networkOf(page);
    expect(net.notices.map(n => n.special)).toEqual([undefined, undefined, true, undefined, undefined, undefined]);
    const one = (title) => parseMetgo(page.replace('Horarios de Navidad', title)).notices[2];
    for (const title of ['Horario de verano', 'Horarios especiales de Fallas', 'Horarios en Semana Santa y Pascua', 'Horarios de Navidad 2026', 'Horarios de Navidad 2026-27', 'Horarios Navidad', 'HORARIOS DE NAVIDAD Y REYES',
      'Horarios de Navidad – 2026', 'Horarios Navidad 2026 – 2027', 'Horarios de Navidad (2026)', 'Horarios de Navidad y Año Nuevo'.normalize('NFD')]) {
      expect([title, one(title).special, one(title).lines.length]).toEqual([title, true, ALL.length]);
    }
    for (const title of ['Horarios de atención al cliente en Navidad', 'Horario de la oficina', 'Horarios de la línea 112A', 'Paradas en Navidad', 'Horarios de venta de bonos SUMA', 'Horario de la Feria de Muestras',
      'Horarios de Navidad y desvíos en Torrent', 'Horarios de verano y cambios de recorrido']) {
      expect([title, one(title).special, one(title).lines.length < 2]).toEqual([title, undefined, true]);
    }
    expect(one('Horarios de la línea 112A').lines).toEqual(['112A']);
  });

  it('leaves the kind to the words: detours are changes, timetables and lists of stops are information', async () => {
    const { net } = await networkOf(page);
    expect(net.notices.every(n => n.kind === null)).toBe(true);
    expect(net.notices.map(n => noticeKind(n))).toEqual(['info', 'info', 'info', 'info', 'change', 'change']);
  });

  it('gives the date of "Actualizado a fecha" as the update of the network, and leaves it out when unreadable', async () => {
    expect((await networkOf(page)).net.updatedAt).toBe('2026-12-22');
    const { net } = await networkOf(page.replace('Actualizado a fecha 22/12/2026', 'Actualizado'));
    expect(net.notices).toHaveLength(6);
    expect(net).not.toHaveProperty('updatedAt');
    expect(parseMetgo(page.replace('22/12/2026', '32/13/2026'))).not.toHaveProperty('updatedAt');
  });

  it('decodes entities in a title', () => {
    const out = parseMetgo(page.replace('Horarios de Navidad', 'Horarios &amp; paradas &#8211; Bail&eacute;n&nbsp;&#x41;'));
    expect(out.notices[2].texts.es.title).toBe('Horarios & paradas – Bailén A');
  });

  it('keeps a notice whose link is not on metgovalencia.com, without the link', () => {
    const out = parseMetgo(page.replace('https://metgovalencia.com/wp-content/uploads/Horarios-Metrobus-Navidad-Completo.pdf', 'https://evil.example/x.pdf'));
    expect(out.notices[2].link).toBeNull();
    const http = parseMetgo(page.replace('https://metgovalencia.com/wp-content/uploads/Horarios-Metrobus-Navidad-Completo.pdf', 'http://metgovalencia.com/a.pdf'));
    expect(http.notices[2].link).toBeNull();
  });

  describe('nothing is dropped silently', () => {
    const BTN = (title, href = 'https://metgovalencia.com/wp-content/uploads/x.pdf') => `<div class="vc_btn3-container"><a class="vc_btn3" href="${href}">${title}</a></div>`;
    const withExtra = (extra) => parseMetgo(page.replace('</article>', `${extra}</article>`)).notices;
    it('shows a link that is not in the usual button, and a button with a renamed class', () => {
      const out = withExtra('<p><a href="https://metgovalencia.com/avisos/obras-1/">Obras en <b>Torrent</b></a></p><div class="otro"><a class="boton" href="https://metgovalencia.com/a.pdf">Aviso nuevo</a></div>');
      expect(out.slice(6).map((n) => [n.texts.es.title, n.link])).toEqual([['Obras en Torrent', 'https://metgovalencia.com/avisos/obras-1/'], ['Aviso nuevo', 'https://metgovalencia.com/a.pdf']]);
    });
    it('leaves out links to other sites, to the page itself and to the home page', () => {
      expect(withExtra('<a href="https://twitter.com/x">X</a><a href="https://metgovalencia.com/">Inicio</a><a href="https://metgovalencia.com/avisos-de-lineas/">Avisos</a><a href="#top">Up</a>')).toHaveLength(6);
    });
    it('fails on a link with no text, also a button', () => {
      expect(() => withExtra('<a href="https://metgovalencia.com/a.pdf"><img src="x"></a>')).toThrow();
      expect(() => withExtra(BTN(' '))).toThrow();
    });
    it('keeps two notices with the same title apart', () => {
      const out = withExtra(BTN('Horarios de Navidad', 'https://metgovalencia.com/b.pdf'));
      expect(new Set(out.map((n) => n.id)).size).toBe(7);
    });
    it('cuts a long title at a word and keeps all of it in the body', () => {
      const title = `Desvío por obras ${'en la avenida de las Cortes '.repeat(5)}`.trim();
      const { es } = withExtra(BTN(title))[6].texts;
      expect(es.title).toMatch(/…$/);
      expect(es.title.length).toBeLessThanOrEqual(91);
      expect(es.body).toBe(title);
    });
  });

  it('gives an empty list when the page is the expected one with no buttons', async () => {
    const empty = page.replace(/<div class="vc_btn3-container[\s\S]*?<\/article>/, '</article>');
    const { net } = await networkOf(empty);
    expect(net.notices).toEqual([]);
    expect(net.updatedAt).toBe('2026-12-22');
  });

  it.each([
    ['a page without the list container', page.replace('id="page-main-content"', 'id="other"')],
    ['a page with another text', page.replace('Autobuses Metropolitanos', 'otra cosa')],
    ['a page that is not HTML', '{"error":"blocked"}'],
    ['a changed page with only the menu', page.slice(0, page.indexOf('<div id="page-main-content"'))],
  ])('gives No data for %s', async (_, body) => {
    expect((await networkOf(body)).net).toEqual({ checkedAt: null, notices: null });
  });

  it('gives No data when the page answers an error', async () => {
    expect((await networkOf(page, 503)).net).toEqual({ checkedAt: null, notices: null });
  });
});
