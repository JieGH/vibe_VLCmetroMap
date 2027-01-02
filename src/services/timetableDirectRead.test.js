// @vitest-environment jsdom
// The airport's Timetable when our server does not answer (#572, ADR-0040).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

const cap = vi.hoisted(() => ({ native: true }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => 'android' } }));

const NOW = Date.parse('2026-12-28T09:00:00Z');
const LIST = JSON.stringify([{ numVuelo: '1', iataCompania: 'FR', nombreCompania: 'Ryanair', fecha: '28/12/2026', horaProgramada: '11:00:00', fechaEstimada: '28/12/2026', horaEstimada: '11:00:00', iataOtro: 'BCN', ciudadIataOtro: 'BARCELONA', estado: 'SCH', tipoAeronave: '738' }]);
const reply = (body, status = 200) => Promise.resolve({ ok: status < 300, status, text: () => Promise.resolve(body) });

let server; // what xarxa.net does
let aena;
let hook;
const calls = (host) => fetch.mock.calls.filter(([url]) => url.includes(host));
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.resetModules(); // the switches and the last Direct Read live in the modules
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  cap.native = true;
  server = () => Promise.reject(new TypeError('certificate'));
  aena = () => reply(LIST);
  vi.stubGlobal('fetch', vi.fn((url) => (url.includes('aena.es') ? aena() : server())));
  hook = (await import('./useFlights')).useFlightTimetable;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const open = async (direction = 'departures') => {
  const r = renderHook(() => hook(direction));
  await flush();
  return r;
};
const planned = [expect.objectContaining({ no: 'FR1', iata: 'BCN' })];

describe('the airport Timetable when our server does not answer', () => {
  it.each([['departures', 'flightType=S'], ['arrivals', 'flightType=L']])('reads %s from Aena itself, as a desktop browser', async (direction, type) => {
    const { result } = await open(direction);
    expect(result.current.flights).toEqual(planned);
    const [[url, init]] = calls('aena.es');
    expect(url).toContain(type);
    expect(url).not.toContain('dosDias');
    expect(init.headers['User-Agent']).toMatch(/^Mozilla\/5\.0 \(Macintosh/);
  });

  it.each([
    ['a 5xx', () => reply('{"checkedAt":null,"flights":null}', 503)],
    ['a page that is not our answer', () => reply('<!doctype html><p>Blocked', 200)],
    ['a refusal page', () => reply('<!doctype html><p>Blocked', 403)],
    ['a cut-off list', () => reply(LIST.slice(0, -20))],
  ])('does so after %s', async (_, answer) => {
    server = answer;
    const { result } = await open();
    expect(result.current.flights).toEqual(planned);
  });

  it('does so after a timeout, also when the fetch ignores the abort', async () => {
    server = () => new Promise(() => {});
    const { result } = await open();
    await flush(20_000);
    expect(result.current.flights).toEqual(planned);
  });

  it.each([
    ['a list', LIST, { flights: planned }],
    ['"No data"', '{"checkedAt":null,"flights":null}', { error: 'nodata' }],
    ['"off"', '{"off":true}', { error: 'off' }],
  ])('asks Aena nothing when our server answers %s', async (_, body, expected) => {
    server = () => reply(body);
    const { result } = await open();
    expect(result.current).toEqual(expected);
    expect(calls('aena.es')).toEqual([]);
  });

  it.each([['the website', false, '/'], ['a device with ?directRead=0', true, '/?directRead=0']])('%s never reads Aena', async (_, native, path) => {
    cap.native = native;
    window.history.replaceState(null, '', path);
    const { result } = await open();
    expect(result.current).toEqual({ error: 'offline' });
    expect(calls('aena.es')).toEqual([]);
  });

  it('asks Aena nothing while the off switch, remembered from before a restart, is off', async () => {
    (await import('./flightBoardOff')).setFlightBoardOff(true);
    vi.resetModules(); // the restart
    hook = (await import('./useFlights')).useFlightTimetable;
    const { result } = await open();
    expect(result.current).toEqual({ error: 'off' });
    expect(calls('aena.es')).toEqual([]);
  });

  it('reads Aena at most once an hour for each direction, and asks our server first every time', async () => {
    (await open()).unmount();
    const again = await open();
    expect(again.result.current.flights).toEqual(planned);
    expect(calls('aena.es')).toHaveLength(1);
    expect(calls('xarxa.net')).toHaveLength(2);
    again.unmount();
    await flush(60 * 60_000);
    await open();
    expect(calls('aena.es')).toHaveLength(2);
  });

  it.each([['refuses', () => reply('no', 403)], ['sends a cut-off list', () => reply(LIST.slice(0, -20))]])('says it could not load when Aena %s, and does not ask again for an hour', async (_, answer) => {
    aena = answer;
    const first = await open();
    expect(first.result.current).toEqual({ error: 'offline' });
    first.unmount();
    await open();
    expect(calls('aena.es')).toHaveLength(1);
  });

  it('asks Aena again at once when the request got no answer', async () => {
    aena = () => Promise.reject(new TypeError('no network'));
    (await open()).unmount();
    aena = () => reply(LIST);
    const { result } = await open();
    expect(result.current.flights).toEqual(planned);
  });
});

describe('the off switch on the website', () => {
  it('is not remembered across a reload', async () => {
    cap.native = false;
    (await import('./flightBoardOff')).setFlightBoardOff(true);
    vi.resetModules();
    expect((await import('./flightBoardOff')).isFlightBoardOff()).toBe(false);
  });
});
