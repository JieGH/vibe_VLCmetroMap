// @vitest-environment jsdom
// The airport's Timetable when our server does not answer (#572, ADR-0040).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

const cap = vi.hoisted(() => ({ native: true, platform: 'android' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => cap.platform } }));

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
  cap.platform = 'android';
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

  it.each([['refuses', () => reply('no', 403)], ['sends another page', () => reply('<!doctype html>')]])('says it could not load when Aena %s, and does not ask again for an hour', async (_, answer) => {
    aena = answer;
    const first = await open();
    expect(first.result.current).toEqual({ error: 'offline' });
    first.unmount();
    await flush(59 * 60_000);
    await open();
    expect(calls('aena.es')).toHaveLength(1);
  });

  it.each([
    ['gets no answer', () => Promise.reject(new TypeError('no network')), 0],
    ['breaks off in the middle of the list', () => Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(new TypeError('cut')) }), 0],
    ['sends a cut-off list', () => reply(LIST.slice(0, -20)), 0],
    ['sends nothing', () => reply(''), 0],
    ['hangs', () => new Promise(() => {}), 20_000],
  ])('asks Aena again after a minute, not before, when Aena %s', async (_, answer, failsAfter) => {
    aena = answer;
    const first = await open();
    await flush(failsAfter);
    expect(first.result.current).toEqual({ error: 'offline' });
    first.unmount();
    aena = () => reply(LIST);
    await flush(59_000);
    const early = await open();
    expect(early.result.current).toEqual({ error: 'offline' });
    expect(calls('aena.es')).toHaveLength(1);
    early.unmount();
    await flush(1_000);
    const { result } = await open();
    expect(result.current.flights).toEqual(planned);
    expect(calls('aena.es')).toHaveLength(2);
  });

  it('shares a read that is still running', async () => {
    aena = () => new Promise(() => {});
    (await open()).unmount();
    await open();
    expect(calls('aena.es')).toHaveLength(1);
  });
});

describe('the wait for our server', () => {
  const hang = () => new Promise(() => {});

  it.each([['android', 12_000], ['ios', 20_000]])('%s gives up on a server that sends nothing after %i ms', async (platform, ms) => {
    cap.platform = platform;
    server = hang;
    await open();
    await flush(ms - 1);
    expect(calls('aena.es')).toEqual([]);
    await flush(1);
    expect(calls('aena.es')).toHaveLength(1);
  });

  it('gives a body 20 s in total once the headers are there', async () => {
    const after = (ms) => () => Promise.resolve({ ok: true, status: 200, text: () => new Promise((done) => setTimeout(() => done(LIST), ms)) });
    server = after(19_000);
    const { result, unmount } = await open();
    await flush(19_000);
    expect(result.current.flights).toEqual(planned);
    expect(calls('aena.es')).toEqual([]);
    unmount();
    server = after(21_000);
    await open();
    await flush(20_000);
    expect(calls('aena.es')).toHaveLength(1);
  });
});

describe('a server that hangs while the user goes away', () => {
  let visibility;
  const see = (state) => { visibility.mockReturnValue(state); act(() => { document.dispatchEvent(new Event('visibilitychange')); }); };
  beforeEach(() => { visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible'); server = () => new Promise(() => {}); });
  afterEach(() => visibility.mockRestore());

  it('asks Aena nothing for a board that was closed', async () => {
    (await open()).unmount();
    await flush(30_000);
    expect(calls('aena.es')).toEqual([]);
  });

  it('asks Aena nothing after the Timetable tab was left, and asks when it is shown again', async () => {
    const { rerender, result } = renderHook(({ direction }) => hook(direction), { initialProps: { direction: 'departures' } });
    await flush();
    rerender({ direction: null }); // another tab
    await flush(30_000);
    expect(calls('aena.es')).toEqual([]);
    server = () => Promise.reject(new TypeError('certificate'));
    rerender({ direction: 'departures' });
    await flush();
    expect(calls('aena.es')).toHaveLength(1);
    expect(result.current.flights).toEqual(planned);
  });

  it('asks Aena nothing while the app is hidden; back on screen it asks our server first again', async () => {
    const { result } = await open();
    see('hidden');
    await flush(30_000);
    expect(calls('aena.es')).toEqual([]);
    see('visible');
    await flush();
    expect(calls('xarxa.net')).toHaveLength(2);
    await flush(12_000);
    expect(calls('aena.es')).toHaveLength(1);
    expect(result.current.flights).toEqual(planned);
  });

  it('asks nobody any more when the board was closed while the app was hidden', async () => {
    const { unmount } = await open();
    see('hidden');
    await flush(30_000);
    unmount();
    see('visible');
    await flush(30_000);
    expect(calls('xarxa.net')).toHaveLength(1);
    expect(calls('aena.es')).toEqual([]);
  });
});

describe('what the device remembers', () => {
  const restart = async () => { vi.resetModules(); hook = (await import('./useFlights')).useFlightTimetable; };

  it('keeps "off" from the Timetable answer across a restart, until the server says on again', async () => {
    server = () => reply('{"off":true}');
    (await open()).unmount();
    await restart();
    expect((await import('./flightBoardOff')).isFlightBoardOff()).toBe(true);
    const board = { checkedAt: new Date(NOW).toISOString(), flights: [] };
    server = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ departures: board, arrivals: board }) });
    const { useFlights } = await import('./useFlights');
    renderHook(() => useFlights());
    await flush();
    await restart();
    expect((await import('./flightBoardOff')).isFlightBoardOff()).toBe(false);
  });

  it('keeps ?directRead=0 for the next start, and =1 takes it back', async () => {
    const start = async (path) => {
      window.history.replaceState(null, '', path);
      vi.resetModules();
      return (await import('../utils/directReadSwitch')).directReadOn();
    };
    expect(await start('/?directRead=0')).toBe(false);
    expect(await start('/')).toBe(false);
    expect(await start('/?directRead=1')).toBe(true);
    expect(await start('/')).toBe(true);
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
