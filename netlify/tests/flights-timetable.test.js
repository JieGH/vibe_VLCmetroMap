// The airport timetable's route (#467, ADR-0032 decision 9). The fixture is real rows of Aena's long list, read 2026-12-28 11:46 Madrid.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { createTimetable } from '../../server/flights/timetable.js';

const real = JSON.parse(fs.readFileSync(new URL('./fixtures/aena-vlc-timetable.json', import.meta.url), 'utf8'));
const T0 = Date.parse('2026-12-28T10:46:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const answer = (body, type = 'application/json') => new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { 'Content-Type': type } });
const serveReal = (type) => answer(type === 'S' ? real.departures : real.arrivals);

// A Cache API stand-in, as one Cloudflare location shares it between isolates.
const memoryCache = () => {
  const m = new Map();
  return { match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined), put: async (k, res) => { m.set(k, await res.text()); } };
};

function setup(serve = serveReal, { at = T0, cache = null } = {}) {
  let t = at;
  const s = { serve };
  const fetch = vi.fn(async (url) => s.serve(new URL(url).searchParams.get('flightType')));
  const make = () => createTimetable({ fetch, now: () => t, cache });
  const handler = make();
  const ask = (direction = 'departures', init, h = handler) => h(new Request(`https://xarxa.net/api/flight-timetable?direction=${direction}`, init));
  return { s, fetch, make, ask, get: async (d) => (await ask(d)).json(), advance: (ms) => { t += ms; } };
}
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const nos = (body) => body.flights.map((f) => f.no);
const NONE = { checkedAt: null, flights: null };

afterEach(() => { vi.restoreAllMocks(); delete process.env.FLIGHT_BOARD_OFF; });

describe('/api/flight-timetable', () => {
  it('asks Aena for one direction, the long list, with a unique address', async () => {
    const { fetch, get } = setup();
    await get('arrivals');
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://www.aena.es/sites/Satellite');
    expect(Object.fromEntries(url.searchParams)).toEqual({ pagename: 'AENA_ConsultarVuelos', airport: 'VLC', flightType: 'L', t: String(T0) });
  });

  it('sends the plan only, also for a cancelled flight, with codeshares as one and two flights of one airline as two', async () => {
    const body = await setup().get('departures');
    expect(body.checkedAt).toBe(new Date(T0).toISOString());
    expect(nos(body)).toEqual(['FR1769', 'FR1686', 'FR1849', 'IB1084']);
    for (const f of body.flights) expect(Object.keys(f)).toEqual(['no', 'also', 'airline', 'scheduled', 'iata', 'city']);
    expect(body.flights[3]).toMatchObject({ also: ['BA1084', 'AV6176'], iata: 'MAD', scheduled: Date.parse('2026-12-29T06:05:00+01:00') });
  });

  it('takes today and seven days by the calendar in Madrid, also just after midnight with an answer read before it', async () => {
    const { s, get, advance } = setup();
    const days = async () => (await get('arrivals')).flights.map((f) => new Date(f.scheduled + HOUR).toISOString().slice(5, 10));
    expect(await days()).toEqual(['12-29', '12-29', '01-04']);
    quiet();
    s.serve = () => new Response('no', { status: 503 });
    advance(Date.parse('2026-12-28T23:30:00Z') - T0); // 00:30 on the 29th in Madrid, 12 h 44 later
    expect(await days()).toEqual(['12-29', '12-29', '01-04', '01-05']);
    advance(HOUR - MIN);
    expect((await get('arrivals')).checkedAt).toBe(new Date(T0).toISOString());
  });

  it('leaves yesterday out', async () => {
    const { get } = setup(serveReal, { at: Date.parse('2026-12-28T23:30:00Z') });
    expect(nos(await get('departures'))).toEqual(['IB1084']);
  });

  // Read at 23:30 on the day before the clocks change, served 24 h later: in spring that is two calendar days on.
  it.each([
    ['spring', '2027-03-27T23:30:00+01:00', ['27', '28', '29', '30', '31', '01', '02', '03', '04', '05', '06'], ['29', '05']],
    ['autumn', '2027-10-30T23:30:00+02:00', ['30', '31', '01', '02', '03', '04', '05', '06', '07', '08', '09'], ['31', '07']],
  ])('keeps the eight days on the %s clock change', async (_, start, days, [first, last]) => {
    const month = (d) => (start.startsWith('2027-03') ? (Number(d) > 20 ? '03' : '04') : (Number(d) > 20 ? '10' : '11'));
    const rows = days.map((d, i) => ({ ...real.departures[1], numVuelo: String(i), fecha: `${d}/${month(d)}/2027` }));
    const { s, get, advance } = setup(() => answer(rows), { at: Date.parse(start) });
    expect((await get()).flights).toHaveLength(8);
    quiet();
    s.serve = () => new Response('no', { status: 503 });
    advance(24 * HOUR);
    const got = (await get()).flights.map((f) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', day: '2-digit' }).format(f.scheduled));
    expect([got.length, got[0], got.at(-1)]).toEqual([8, first, last]);
  });

  it('reads Aena at most once an hour per direction', async () => {
    const { fetch, get, advance } = setup();
    await get('departures'); await get('departures'); await get('arrivals');
    advance(59 * MIN);
    await get('departures'); await get('arrivals');
    expect(fetch).toHaveBeenCalledTimes(2);
    advance(2 * MIN);
    await get('departures');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('reads once for requests at the same moment with nothing kept, in one isolate and in two of one location', async () => {
    for (const cache of [null, memoryCache()]) {
      let release;
      const gate = new Promise((r) => { release = r; });
      const { fetch, make, ask } = setup(async (type) => { await gate; return serveReal(type); }, { cache });
      const first = ask('departures');
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      const others = [ask('departures'), ...(cache ? [ask('departures', undefined, make())] : [])];
      release();
      for (const res of await Promise.all([first, ...others])) expect((await res.json()).flights).toHaveLength(4);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('waits an hour after a failed read, with nothing to show meanwhile', async () => {
    quiet();
    const { s, fetch, get, advance } = setup(() => new Response('no', { status: 403 }));
    expect(await get()).toEqual(NONE);
    s.serve = serveReal;
    advance(59 * MIN);
    expect(await get()).toEqual(NONE);
    expect(fetch).toHaveBeenCalledTimes(1);
    advance(2 * MIN);
    expect((await get()).flights).toHaveLength(4);
  });

  it.each([
    ['an empty list', () => answer([])],
    ['a list with none of the days', () => answer([{ ...real.departures[0], fecha: '01/03/2027' }])],
    ['a page', () => answer('<html></html>', 'text/html')],
    ['a list under the wrong content type', () => answer(real.departures, 'text/html')],
    ['a page called JSON', () => answer('<html></html>')],
    ['an error status', () => new Response('no', { status: 500 })],
  ])('keeps the good answer, with its own time, for 24 hours when Aena sends %s', async (_, bad) => {
    quiet();
    const { s, get, advance } = setup();
    const good = await get();
    s.serve = bad;
    advance(2 * HOUR);
    const later = await get();
    expect(later.checkedAt).toBe(good.checkedAt);
    expect(nos(later)).toContain('IB1084');
    advance(22 * HOUR + MIN);
    expect(await get()).toEqual(NONE);
  });

  it('refuses any other direction and method without reading Aena', async () => {
    const { fetch, ask } = setup();
    for (const d of ['', 'S', 'both', 'constructor', 'departures%26x']) expect((await ask(d)).status).toBe(400);
    expect((await ask('departures', { method: 'POST' })).status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is open to the native apps and is never kept by a browser or the edge', async () => {
    const res = await setup().ask();
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers { off: true } while FLIGHT_BOARD_OFF is 1, without reading Aena', async () => {
    process.env.FLIGHT_BOARD_OFF = '1';
    const { fetch, get } = setup();
    expect(await get()).toEqual({ off: true });
    expect(fetch).not.toHaveBeenCalled();
  });
});
