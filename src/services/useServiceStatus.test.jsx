// @vitest-environment jsdom
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useServiceStatus, POLL_MS } from './useServiceStatus';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

const networks = { metrovalencia: { checkedAt: null, notices: [] } };
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ networks }) }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); window.history.replaceState(null, '', '/'); resetServiceStatusSwitch(); });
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
    const { result } = renderHook(() => useServiceStatus());
    await flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.networks).toBeNull();
  });
});
