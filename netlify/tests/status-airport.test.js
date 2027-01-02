import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { airportNotices, parseAirportPage } from '../status-sources/airport.js';
import { airportFlights } from '../status-sources/airportFlights.js';
import { noticeKind } from '../../src/utils/operatorNotices.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const PAGES = { es: 'https://www.aena.es/es/valencia.html', va: 'https://www.aena.es/va/valencia.html', en: 'https://www.aena.es/en/valencia.html' };
// `answers` maps es, va or en (the path of the address) to a body; a missing one is a 404.
const fakeFetch = (answers) => vi.fn(async (url) => {
  const a = answers[new URL(url).pathname.split('/')[1]];
  return a == null ? new Response('', { status: 404 }) : new Response(a);
});
const same = (html) => ({ es: html, va: html, en: html });

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Aena notices of Valencia airport', () => {
  it('is a source of the airport network, read every 10 minutes', () => {
    expect(airportNotices).toMatchObject({ key: 'airport-notices', network: 'airport', ttlMs: 600000 });
  });

  it('reads the current Ebola notice in three languages from the Aena addresses (Valencian is va), as information with the airport page as link', async () => {
    const f = fakeFetch({ es: fx('aena-valencia-es.html'), va: fx('aena-valencia-es.html'), en: fx('aena-valencia-en.html') });
    const [n, ...rest] = await airportNotices.read(f);
    expect(rest).toEqual([]);
    expect(f.mock.calls.map(([u]) => u).sort()).toEqual(Object.values(PAGES).sort());
    expect(f.mock.calls[0][1].headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
    expect(n).toMatchObject({ id: 'airport-0', kind: 'info', lines: [], start: null, end: null, link: PAGES.es });
    expect(n.texts.es).toEqual({ title: 'BROTE DE ÉBOLA', body: 'BROTE DE ÉBOLA Información del Ministerio de Sanidad para las personas que tengan previsto viajar a las zonas con casos detectados.', link: PAGES.es });
    expect(n.texts.en.title).toBe('EBOLA OUTBREAK');
    expect(n.texts.ca.link).toBe(PAGES.va);
    expect(JSON.stringify(n)).not.toMatch(/lightbox|Descargar|PDF/); // the lightbox is not part of the text
  });

  it('gives no notice for a page without the notices section, and fails for a page that is not the airport page', async () => {
    expect(await airportNotices.read(fakeFetch(same(fx('aena-valencia-none.html'))))).toEqual([]);
    await expect(airportNotices.read(fakeFetch(same('<html>blocked</html>')))).rejects.toThrow();
    await expect(airportNotices.read(fakeFetch({}))).rejects.toThrow();
  });

  it('throws for a section with text but no readable notice, and uses the languages that answer', async () => {
    const odd = '<html class="aeropuerto-home"><section id="avisos"><p>Aviso nuevo</p></section></html>';
    expect(() => parseAirportPage(odd)).toThrow();
    const [n] = await airportNotices.read(fakeFetch({ es: odd, va: fx('aena-valencia-es.html') }));
    expect(Object.keys(n.texts)).toEqual(['ca']);
  });

  it('pairs languages by position when they have as many notices, else uses the longest list only', async () => {
    const two = fx('aena-archive-2025-05.html');
    const one = fx('aena-valencia-es.html');
    expect((await airportNotices.read(fakeFetch(same(two)))).map((n) => Object.keys(n.texts).join())).toEqual(['es,ca,en', 'es,ca,en']);
    const uneven = await airportNotices.read(fakeFetch({ es: two, va: one, en: one }));
    expect(uneven.map((n) => Object.keys(n.texts).join())).toEqual(['es', 'es']);
  });

  // Aena marks travel advice as urgent: its level is not read, the words decide, and what they do not know is information.
  it('reads the travel advice of the archived pages as information (UK entry permit, mpox, Brexit)', async () => {
    const out = await airportNotices.read(fakeFetch(same(fx('aena-archive-2025-05.html'))));
    expect(out.map((n) => [n.texts.es.title, n.kind])).toEqual([['CAMBIOS EN LOS REQUISITOS DE ENTRADA A REINO UNIDO', 'info'], ['BROTE MPOX (VIRUELA DEL MONO)', 'info']]);
    const old = await airportNotices.read(fakeFetch(same(fx('aena-archive-2021-10.html'))));
    expect(old.find((n) => n.texts.es.title === 'BREXIT').kind).toBe('info');
    expect(old).toHaveLength(4); // the lightbox of a notice holds a nested article that is not a notice
  });

  it('leaves the kind to the word rules when a text is about operations', () => {
    const text = (body) => ({ texts: { es: { title: 'AVISO', body } } });
    expect(noticeKind(text('Servicio suspendido en la terminal'), 'info')).toBe('disruption');
    expect(noticeKind(text('Sin novedades'), 'info')).toBe('info');
    expect(noticeKind(text('Sin novedades'))).toBe('change');
  });
});

describe('cancelled and diverted flights of today', () => {
  const NOW = Date.parse('2026-12-23T12:00:00Z'); // 13:00 in Madrid
  const template = JSON.parse(fx('aena-vlc-departures.json'))[0];
  // `n` flights of today, from 14:00, of which the first `cancelled` are cancelled (CAN) and the next `diverted` diverted (DES).
  const rows = (n, cancelled = 0, diverted = 0, type = 'S') => Array.from({ length: n }, (_, i) => ({
    ...template, tipoVuelo: type, numVuelo: String(1000 + i), fecha: '23/12/2026', fechaEstimada: '23/12/2026',
    horaProgramada: `${14 + Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}:00`, horaEstimada: `${14 + Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}:00`,
    estado: i < cancelled ? 'CAN' : i < cancelled + diverted ? 'DES' : 'SCH',
  }));
  const ONE = rows(1, 0, 0, 'L'); // a board is never empty: one arrival stands for the others
  const serve = (dep, arr) => vi.fn(async (url) => {
    const rowsOf = new URL(url).searchParams.get('flightType') === 'S' ? dep : arr;
    return rowsOf ? new Response(JSON.stringify(rowsOf)) : new Response('', { status: 500 });
  });
  const run = (f) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); vi.spyOn(console, 'warn').mockImplementation(() => {}); return airportFlights.read(f); };

  it('is a source of the airport network, read every 2 minutes', () => {
    expect(airportFlights).toMatchObject({ key: 'airport-flights', network: 'airport', ttlMs: 120000 });
  });

  it('gives no notice when nothing is cancelled or diverted', async () => {
    expect(await run(serve(rows(20), ONE))).toEqual([]);
  });

  it('gives an information notice in three languages for a few flights, with the Aena flight page as link', async () => {
    const [n] = await run(serve(rows(30, 2, 1), ONE));
    expect(n).toMatchObject({ kind: 'info', lines: [], start: null, end: null, link: 'https://www.aena.es/es/infovuelos.html' });
    expect(n.texts.en.title).toBe("Cancelled or diverted: 3 of the 31 flights on today's board");
    expect(n.texts.es.title).toBe('Cancelados o desviados: 3 de los 31 vuelos del panel de hoy');
    expect(n.texts.ca.title).toBe("Cancel·lats o desviats: 3 dels 31 vols del panell de hui");
  });

  it('is a disruption from 10 flights and 10 % of the board: both limits', async () => {
    expect((await run(serve(rows(99, 10), ONE)))[0].kind).toBe('disruption'); // 10 of 100
    expect((await run(serve(rows(100, 10), ONE)))[0].kind).toBe('info'); // 10 of 101 is under 10 %
    expect((await run(serve(rows(29, 9), ONE)))[0].kind).toBe('info'); // 30 %, but only 9
    expect((await run(serve(rows(10, 5, 5), ONE)))[0].kind).toBe('disruption'); // diverted count too
  });

  it('counts only flights of today in Madrid', async () => {
    const tomorrow = rows(5, 5).map((r) => ({ ...r, fecha: '24/12/2026', fechaEstimada: '24/12/2026' }));
    expect(await run(serve([...rows(10), ...tomorrow], ONE))).toEqual([]);
  });

  it('says partial when one board is missing, and fails when both are', async () => {
    const out = await run(serve(rows(20, 2), null));
    expect(out.partial).toBe(true);
    expect(out.notices[0].texts.en.title).toBe("Cancelled or diverted: 2 of the 20 flights on today's board");
    expect((await run(serve(rows(20), null)))).toMatchObject({ notices: [], partial: true });
    await expect(run(serve(null, null))).rejects.toThrow();
  });

  it('does not read Aena while the off switch of the Flight Board is on', async () => {
    process.env.FLIGHT_BOARD_OFF = '1';
    const f = serve(rows(20, 2), ONE);
    try { await expect(run(f)).rejects.toThrow(); expect(f).not.toHaveBeenCalled(); } finally { delete process.env.FLIGHT_BOARD_OFF; }
  });
});
