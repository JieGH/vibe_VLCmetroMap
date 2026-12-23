import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { createFlights } from '../../server/flights/flights.js';

const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const departures = fixture('aena-vlc-departures.json');
const arrivals = fixture('aena-vlc-arrivals.json');
const T0 = Date.parse('2026-12-23T12:00:00Z'); // 13:00 in Madrid, the same hour the fixtures were read
const MIN = 60_000;
const answer = (rows) => new Response(JSON.stringify(rows));

function setup(serve = (type) => answer(type === 'S' ? departures : arrivals)) {
  let t = T0;
  const fetch = vi.fn(async (url) => serve(new URL(url).searchParams.get('flightType')));
  const handler = createFlights({ fetch, now: () => t, cache: null });
  const ask = (init) => handler(new Request('https://xarxa.net/api/flights', init));
  return { fetch, ask, get: async () => (await ask()).json(), advance: (ms) => { t += ms; } };
}
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

afterEach(() => { vi.restoreAllMocks(); delete process.env.FLIGHT_BOARD_OFF; });

describe('/api/flights', () => {
  it('answers GET only, with CORS for the native apps and a cache time that suits a 30 s poll', async () => {
    const { ask } = setup();
    const ok = await ask();
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(ok.headers.get('Cache-Control')).toBe('public, max-age=15');
    expect((await ask({ method: 'POST' })).status).toBe(405);
  });

  it('answers both boards with the time of the last good read, and only what the screen needs', async () => {
    const { departures: d, arrivals: a } = await setup().get();
    expect(d).toMatchObject({ checkedAt: new Date(T0).toISOString(), stale: false });
    expect(a.checkedAt).toBe(new Date(T0).toISOString());
    const f = d.flights.find((x) => x.no === 'FR642');
    expect(f).toMatchObject({ status: 'boarding', iata: 'STN', delay: 89, airline: 'Ryanair' });
    expect(Object.keys(f).sort()).toEqual(['airline', 'also', 'belt', 'city', 'delay', 'desks', 'expected', 'gate', 'hall', 'iata', 'no', 'scheduled', 'status', 'terminal', 'type']);
    expect(a.flights.find((x) => x.no === 'FR7470')).toMatchObject({ status: 'bags', belt: '4' });
  });

  it('applies the leaving rules, so a flight that left long ago is not sent', async () => {
    const { get, advance } = setup();
    expect((await get()).departures.flights.some((f) => f.no === 'FR4487')).toBe(true); // left 12:10Z, stays until 12:25Z
    advance(26 * MIN);
    expect((await get()).departures.flights.some((f) => f.no === 'FR4487')).toBe(false);
  });

  it('ends the board with the end of tomorrow, Madrid time: the third day Aena sends is not sent', async () => {
    const { departures: d, arrivals: a } = await setup().get();
    const last = Date.parse('2026-12-24T23:59:59+01:00');
    for (const board of [d, a]) {
      expect(board.flights.some((f) => f.scheduled > Date.parse('2026-12-24T12:00:00+01:00'))).toBe(true);
      expect(board.flights.every((f) => f.scheduled <= last)).toBe(true);
    }
  });

  it('asks Aena with a unique address, no user input and no User-Agent', async () => {
    const { fetch, ask, advance } = setup();
    await ask(new Request('https://xarxa.net/api/flights?airport=MAD&flightType=X&t=1', { headers: { 'User-Agent': 'x' } }));
    advance(31_000);
    await ask();
    const urls = fetch.mock.calls.map((c) => c[0]);
    expect(urls).toHaveLength(4);
    expect(new Set(urls).size).toBe(4);
    for (const u of urls) {
      const q = new URL(u);
      expect(q.origin + q.pathname).toBe('https://www.aena.es/sites/Satellite');
      expect(q.searchParams.get('airport')).toBe('VLC');
      expect(['S', 'L']).toContain(q.searchParams.get('flightType'));
      expect(q.searchParams.get('t')).toMatch(/^\d+$/);
    }
    for (const c of fetch.mock.calls) expect(Object.keys(c[1]?.headers ?? {}).map((h) => h.toLowerCase())).not.toContain('user-agent');
  });

  it('reads each board at most every 30 s for all visitors together', async () => {
    const { fetch, get, advance } = setup();
    await get(); await get();
    expect(fetch).toHaveBeenCalledTimes(2); // S and L
    advance(29_000); await get();
    expect(fetch).toHaveBeenCalledTimes(2);
    advance(2_000); await get();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  describe('answers of a lagging Aena server (ADR-0027 decision 12)', () => {
    const fr642 = (rows, change) => rows.map((r) => (r.numVuelo === '642' && r.iataCompania === 'FR' ? { ...r, ...change } : r));
    const old = departures;
    const next = fr642(departures, { puertaPrimera: '9', estado: 'ULL' });
    const gate = async (get) => (await get()).departures.flights.find((f) => f.no === 'FR642');

    it('alternating answers show the new gate and status at once and never go back to the old ones', async () => {
      const seq = [old, next, old, next, old, old, next, old];
      let n = 0;
      const { get, advance } = setup((type) => answer(type === 'S' ? seq[Math.min(n++, seq.length - 1)] : arrivals));
      const seen = [];
      for (let i = 0; i < seq.length; i++) { const f = await gate(get); seen.push([f.gate, f.status]); advance(31_000); }
      const first = seen[0];
      expect(first).toEqual(['3 / 2', 'boarding']);
      expect(seen.slice(1)).toEqual(Array(seq.length - 1).fill(['9 / 2', 'lastcall']));
    });

    it('still reads each board at most every 30 s while it holds back', async () => {
      let n = 0;
      const { fetch, get, advance } = setup((type) => answer(type === 'S' ? (n++ % 2 ? old : next) : arrivals));
      for (let i = 0; i < 6; i++) { await get(); await get(); advance(31_000); }
      expect(fetch).toHaveBeenCalledTimes(12);
    });

    it('the time of the answer and its stale mark follow successful reads only', async () => {
      const seq = [next, old];
      let n = 0;
      const { get, advance } = setup((type) => answer(type === 'S' ? seq[Math.min(n++, 1)] : arrivals));
      await get();
      advance(31_000);
      const d = (await get()).departures;
      expect(d).toMatchObject({ checkedAt: new Date(T0 + 31_000).toISOString(), stale: false });
    });
  });

  describe('failure', () => {
    const flaky = () => {
      const s = { down: false };
      return { s, ...setup((type) => (s.down ? new Response('no', { status: 503 }) : answer(type === 'S' ? departures : arrivals))) };
    };

    it('serves the last good board with its own time and a stale mark for 10 minutes, then No data', async () => {
      quiet();
      const { s, get, advance } = flaky();
      const first = await get();
      s.down = true;
      advance(36_000);
      const later = (await get()).departures;
      expect(later).toMatchObject({ checkedAt: first.departures.checkedAt, stale: true });
      expect(later.flights.length).toBeGreaterThan(0);
      advance(9 * MIN);
      expect((await get()).departures.stale).toBe(true);
      advance(1.5 * MIN);
      expect((await get()).departures).toEqual({ checkedAt: null, flights: null });
    });

    it('one board failing does not remove the other', async () => {
      quiet();
      const { get } = setup((type) => (type === 'S' ? new Response('no', { status: 500 }) : answer(arrivals)));
      const { departures: d, arrivals: a } = await get();
      expect(d).toEqual({ checkedAt: null, flights: null });
      expect(a.flights.length).toBeGreaterThan(0);
    });

    it('an answer that is not a list, an empty list, or a list with no readable row is a failure', async () => {
      quiet();
      for (const body of [{ error: 'x' }, [], [{ numVuelo: '', fecha: '23/12/2026' }], 'text']) {
        const { get } = setup(() => answer(body));
        expect(await get()).toEqual({ departures: { checkedAt: null, flights: null }, arrivals: { checkedAt: null, flights: null } });
      }
    });

    it('does not cache a No data answer', async () => {
      quiet();
      const { ask } = setup(() => new Response('no', { status: 500 }));
      expect((await ask()).headers.get('Cache-Control')).toBe('no-store');
    });
  });

  describe('off switch', () => {
    it('answers { off: true } without reading any source when FLIGHT_BOARD_OFF is 1, and works again when it is not', async () => {
      const { fetch, ask } = setup();
      process.env.FLIGHT_BOARD_OFF = '1';
      expect(await (await ask()).json()).toEqual({ off: true });
      expect(fetch).not.toHaveBeenCalled();
      delete process.env.FLIGHT_BOARD_OFF;
      expect((await (await ask()).json()).departures.flights.length).toBeGreaterThan(0);
    });

    it('counts only 1 as off: 0, true, yes and an empty value leave the board on', async () => {
      for (const value of ['0', 'true', 'yes', '']) {
        process.env.FLIGHT_BOARD_OFF = value;
        const { ask } = setup();
        expect((await (await ask()).json()).departures.flights.length).toBeGreaterThan(0);
      }
    });
  });
});
