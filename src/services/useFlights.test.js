// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

const cap = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native } }));
import { useFlights, POLL_MS, KEEP_MS } from './useFlights';
import { useFlightBoardOff, setFlightBoardOff } from './flightBoardOff';

const board = { checkedAt: '2026-12-23T10:00:00.000Z', stale: false, flights: [] };
const body = { departures: board, arrivals: board };
const ok = (json) => Promise.resolve({ ok: true, json: () => Promise.resolve(json) });
const visibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};
let fetchMock;
beforeEach(() => {
  vi.useFakeTimers();
  cap.native = false;
  fetchMock = vi.fn(() => ok(body));
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  act(() => setFlightBoardOff(false));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

describe('polling the flight board', () => {
  it('asks at once, then every 30 s while visible', async () => {
    const { result } = renderHook(() => useFlights());
    expect(result.current.boards).toBeNull();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/flights');
    expect(result.current.boards).toEqual(body);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not ask in the background, and asks again on coming back', async () => {
    renderHook(() => useFlights());
    await flush();
    act(() => visibility('hidden'));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => visibility('visible'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never has two requests in flight', async () => {
    let release;
    fetchMock.mockImplementation(() => new Promise((r) => { release = () => r({ ok: true, json: () => Promise.resolve(body) }); }));
    renderHook(() => useFlights());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release();
    await flush();
  });

  it('native apps ask xarxa.net', async () => {
    cap.native = true;
    renderHook(() => useFlights());
    await flush();
    expect(fetchMock.mock.calls[0][0]).toBe('https://xarxa.net/api/flights');
  });

  it('keeps the last answer when a poll fails, marks no connection, and drops it after 10 minutes', async () => {
    const { result } = renderHook(() => useFlights());
    await flush();
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(result.current.offline).toBe(true);
    expect(result.current.boards).toEqual(body);
    await act(() => vi.advanceTimersByTimeAsync(KEEP_MS));
    expect(result.current.boards).toBeNull();
    expect(result.current.offline).toBe(true);
    fetchMock.mockImplementation(() => ok(body));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(result.current.offline).toBe(false);
    expect(result.current.boards).toEqual(body);
  });

  it('an answer that is not the expected one counts as a failure', async () => {
    fetchMock.mockImplementation(() => ok({ hello: 1 }));
    const { result } = renderHook(() => useFlights());
    await flush();
    expect(result.current.boards).toBeNull();
    expect(result.current.offline).toBe(true);
  });

  it('{ off: true } sets the server off switch and shows nothing; the next real answer clears it', async () => {
    fetchMock.mockImplementation(() => ok({ off: true }));
    const { result } = renderHook(() => ({ f: useFlights(), off: useFlightBoardOff() }));
    await flush();
    expect(result.current.off).toBe(true);
    expect(result.current.f.boards).toBeNull();
    expect(result.current.f.offline).toBe(false);
    fetchMock.mockImplementation(() => ok(body));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(result.current.off).toBe(false);
    expect(result.current.f.boards).toEqual(body);
  });

  it('after unmount the interval and the visibility listener are gone', async () => {
    const { unmount } = renderHook(() => useFlights());
    await flush();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    act(() => visibility('visible'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a request that ends lets the next poll go, and coming back to the screen meanwhile does not start a second one', async () => {
    let release;
    fetchMock.mockImplementation(() => new Promise((r) => { release = () => r({ ok: true, json: () => Promise.resolve(body) }); }));
    renderHook(() => useFlights());
    await flush();
    act(() => visibility('visible'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release();
    await flush();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    await flush();
  });
});
