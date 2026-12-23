import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createServiceStatus } from '../functions/service-status.js';
import { metrobus } from '../status-sources/metrobus.js';
import { noticeKind } from '../../src/utils/operatorNotices.js';

// A trimmed copy of https://metgovalencia.com/avisos-de-lineas/ of 2026-12-23: the menu, the list and a cookie banner.
const page = fs.readFileSync(new URL('./fixtures/metrobus-avisos.html', import.meta.url), 'utf8');
const html = (status = 200) => (body) => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });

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
    expect(net.notices.map(n => n.lines)).toEqual([[], [], [], [], [], ['130B', '136C', '140N']]);
    const one = (title) => metrobus.parse(page.replace('Horarios de Navidad', title)).notices[2].lines;
    expect(one('Desvío de las líneas 130B y 136C por la CV-35 en 2026')).toEqual(['130B', '136C']);
    expect(one('Línea 111: parada 1234 suprimida el 23/12/2026')).toEqual(['111']);
    expect(one('Obras en la CV-35, parada 680 y año 2026')).toEqual([]);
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
    expect(metrobus.parse(page.replace('22/12/2026', '32/13/2026'))).not.toHaveProperty('updatedAt');
  });

  it('decodes entities in a title', () => {
    const out = metrobus.parse(page.replace('Horarios de Navidad', 'Horarios &amp; paradas &#8211; Bail&eacute;n&nbsp;&#x41;'));
    expect(out.notices[2].texts.es.title).toBe('Horarios & paradas – Bailén A');
  });

  it('keeps a notice whose link is not on metgovalencia.com, without the link', () => {
    const out = metrobus.parse(page.replace('https://metgovalencia.com/wp-content/uploads/Horarios-Metrobus-Navidad-Completo.pdf', 'https://evil.example/x.pdf'));
    expect(out.notices[2].link).toBeNull();
    const http = metrobus.parse(page.replace('https://metgovalencia.com/wp-content/uploads/Horarios-Metrobus-Navidad-Completo.pdf', 'http://metgovalencia.com/a.pdf'));
    expect(http.notices[2].link).toBeNull();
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
