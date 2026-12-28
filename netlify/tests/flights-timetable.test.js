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
  return { m, match: async (k) => m.get(k)?.clone(), put: async (k, res) => { m.set(k, new Response(await res.arrayBuffer(), res)); } };
};

function setup(serve = serveReal, { at = T0, cache = null } = {}) {
  let t = at;
  const s = { serve };
  const fetch = vi.fn(async (url) => s.serve(new URL(url).searchParams.get('flightType')));
  const make = () => createTimetable({ fetch, now: () => t, cache });
  const handler = make();
  const ask = (direction = 'departures', init, h = handler) => h(new Request(`https://xarxa.net/api/flight-timetable?direction=${direction}`, init));
  // The list as sent, with the time it was read; the 'no data' and off answers as they are.
  const get = async (d) => {
    const res = await ask(d);
    const body = await res.json();
    return Array.isArray(body) ? { checkedAt: res.headers.get('X-Checked-At'), rows: body } : body;
  };
  return { s, fetch, make, ask, get, advance: (ms) => { t += ms; } };
}
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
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

  it('passes the list through byte for byte, with the time of the read in a header other origins may see', async () => {
    const sent = JSON.stringify(real.departures, null, 1);
    for (const cache of [null, memoryCache()]) {
      const { ask } = setup(() => answer(sent), { cache });
      for (const res of [await ask(), await ask()]) {
        expect(await res.text()).toBe(sent);
        expect(res.headers.get('Content-Type')).toBe('application/json');
        expect(res.headers.get('X-Checked-At')).toBe(new Date(T0).toISOString());
        expect(res.headers.get('Access-Control-Expose-Headers')).toBe('X-Checked-At');
      }
    }
  });

  it('takes a whole list whatever its Content-Type says: nobody has recorded what Aena sends', async () => {
    const { get } = setup((type) => answer(type === 'S' ? real.departures : real.arrivals, 'text/plain'));
    expect((await get('departures')).rows).toEqual(real.departures);
  });

  it('keeps the two directions apart, and serves the list another isolate of the location read', async () => {
    const cache = memoryCache();
    const { fetch, make, ask } = setup(serveReal, { cache });
    await ask('departures'); await ask('arrivals');
    const other = make();
    expect(await (await ask('departures', undefined, other)).json()).toEqual(real.departures);
    expect(await (await ask('arrivals', undefined, other)).json()).toEqual(real.arrivals);
    expect(fetch).toHaveBeenCalledTimes(2);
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
      for (const res of await Promise.all([first, ...others])) expect((await res.json())).toHaveLength(real.departures.length);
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
    expect((await get()).rows).toHaveLength(real.departures.length);
  });

  it.each([
    ['an empty list', () => answer([])],
    ['a list cut short', () => answer(JSON.stringify(real.departures).slice(0, -20))],
    ['a list of something else', () => answer('["a"]')],
    ['an object', () => answer({ error: 'x' })],
    ['a page', () => answer('<html></html>', 'text/html')],
    ['an error as a list', () => answer([{ error: 'x' }])],
    ['an error status', () => new Response('no', { status: 500 })],
  ])('keeps the good answer, with its own time, for 24 hours when Aena sends %s', async (_, bad) => {
    quiet();
    const { s, get, advance } = setup();
    const good = await get();
    s.serve = bad;
    advance(2 * HOUR);
    const later = await get();
    expect(later.checkedAt).toBe(good.checkedAt);
    expect(later.rows).toEqual(real.departures);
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
