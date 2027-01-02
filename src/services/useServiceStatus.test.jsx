// @vitest-environment jsdom
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useServiceStatus, useNotices, useCurrentNotices, POLL_MS } from './useServiceStatus';
import { setFlightBoardOff } from './flightBoardOff';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

const networks = { metrovalencia: { checkedAt: null, notices: [] } };
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ networks }) }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); setFlightBoardOff(false); vi.useRealTimers(); window.history.replaceState(null, '', '/'); resetServiceStatusSwitch(); });
const flush = () => act(async () => {});

describe('useServiceStatus', () => {
  it('asks once for every user of it, every 5 minutes, and stops with the last', async () => {
    const a = renderHook(() => useServiceStatus());
    const b = renderHook(() => useServiceStatus());
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(b.result.current.networks).toEqual(networks);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(fetch).toHaveBeenCalledTimes(2);
    a.unmount();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(fetch).toHaveBeenCalledTimes(3);
    b.unmount();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not ask with ?serviceStatus=0, nor for a user that needs nothing', async () => {
    renderHook(() => useServiceStatus(false));
    await flush();
    expect(fetch).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/?serviceStatus=0');
    resetServiceStatusSwitch(); // the app reads its address once, at load
    const { result } = renderHook(() => useServiceStatus());
    await flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.networks).toBeNull();
  });
});

const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const notice = { id: 'a', kind: 'disruption', lines: ['3'], texts: { es: { title: 'Servicio interrumpido' } } };
const answer = (all) => { globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ networks: all }) })); };
const noServer = () => { globalThis.fetch = vi.fn(async () => { throw new TypeError('offline'); }); };
// One run of the app: what it shows at its first render, before any request ends.
async function open(hook = () => useServiceStatus().networks) {
  const seen = [];
  const { unmount } = renderHook(() => seen.push(hook()));
  const first = seen[0];
  await flush();
  unmount();
  return first;
}

describe('the last good answer, kept on the device (#573)', () => {
  it('is there at the first render of the next start, also without our server', async () => {
    const saved = { metrovalencia: { checkedAt: at(5), notices: [notice] } };
    answer(saved);
    await open();
    noServer();
    expect(await open()).toEqual(saved);
  });

  it('is judged by the present time: 60 minutes per network, by the same rule, also with a clock set back', async () => {
    answer({
      metrovalencia: { checkedAt: at(59), notices: [notice] },
      emt: { checkedAt: at(61), notices: [notice] },
      renfe: { checkedAt: at(-120), notices: [notice] }, // "checked in two hours": the phone's clock was set back
    });
    await open();
    noServer();
    const shown = (network) => open(() => useNotices(network, ['3'], Date.now()));
    expect(await shown('metrovalencia')).toEqual([notice]);
    expect(await shown('emt')).toBeUndefined();
    expect(await shown('renfe')).toBeUndefined();
  });

  it('does not show an ended notice as in force', async () => {
    const ended = { ...notice, id: 'b', end: at(1) };
    answer({ metrovalencia: { checkedAt: at(5), notices: [notice, ended] } });
    await open();
    noServer();
    const ids = await open(() => useCurrentNotices('metrovalencia', ['3'], Date.now()).map((n) => n.id));
    expect(ids).toEqual(['a']);
  });

  it('is replaced by a new answer, also one with No data or without the airport', async () => {
    answer({ emt: { checkedAt: at(5), notices: [notice] }, airport: { checkedAt: at(5), notices: [] } });
    await open();
    const next = { emt: { checkedAt: null, notices: null } };
    answer(next);
    await open();
    noServer();
    expect(await open()).toEqual(next);
  });

  it('that is damaged or of a wrong shape is not used and breaks nothing', async () => {
    noServer();
    for (const raw of ['{"emt":', '7', '"x"', '[]', 'null']) {
      localStorage.setItem('xarxa_notices', raw);
      expect(await open()).toBeNull();
    }
    const nodata = { checkedAt: null, notices: null };
    for (const entry of [null, 5, { checkedAt: at(1), notices: {} }, { checkedAt: at(1), notices: [null] }, { checkedAt: at(1), notices: [{ lines: '3', texts: {} }] }]) {
      localStorage.setItem('xarxa_notices', JSON.stringify({ airport: entry }));
      expect(await open()).toEqual({ airport: nodata }); // the key stays: without it the airport's tab would hide
    }
  });

  it('is not needed: full or blocked storage changes nothing', async () => {
    const blocked = () => { throw new DOMException('no', 'QuotaExceededError'); };
    for (const method of ['getItem', 'setItem', 'removeItem']) vi.spyOn(Storage.prototype, method).mockImplementation(blocked);
    const { result } = renderHook(() => useServiceStatus());
    await flush();
    expect(result.current.networks).toEqual(networks);
  });

  it('does not bring back an older answer when the storage is full', async () => {
    answer({ airport: { checkedAt: at(5), notices: [] } });
    await open();
    answer(networks);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('no', 'QuotaExceededError'); });
    await open();
    full.mockRestore();
    noServer();
    expect(await open()).toBeNull();
  });

  it('leaves the airport out when the Flight Board was heard as off since', async () => {
    answer({ ...networks, airport: { checkedAt: at(5), notices: [] } });
    await open();
    setFlightBoardOff(true); // from /api/flights
    noServer();
    expect(await open()).toEqual(networks);
  });

  it('is not read with ?serviceStatus=0', async () => {
    localStorage.setItem('xarxa_notices', JSON.stringify(networks));
    window.history.replaceState(null, '', '/?serviceStatus=0');
    expect(await open()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
