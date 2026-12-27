// @vitest-environment jsdom
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useGetMeHere } from './useGetMeHere';

const native = vi.hoisted(() => ({ value: true }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }));
vi.mock('../../services/openSettings', () => ({ openAppSettings: vi.fn() }));

afterEach(cleanup);

const failed = async (status, isNative = true) => {
  native.value = isNative;
  const hook = renderHook(() => useGetMeHere('s', null, async () => ({ status })));
  await act(async () => { hook.result.current.start(); });
  return hook.result.current;
};

describe('Get me here without a location', () => {
  it('offers Try again after every kind of failure', async () => {
    for (const status of ['timeout', 'declined', 'servicesOff', 'unavailable', 'denied']) {
      expect((await failed(status)).retry).toBeTypeOf('function');
    }
  });

  it('offers Open settings only for a refusal, and only in the apps', async () => {
    expect((await failed('denied')).openSettings).toBeTypeOf('function');
    expect((await failed('denied', false)).openSettings).toBeNull();
    for (const status of ['timeout', 'declined', 'servicesOff', 'unavailable']) {
      expect((await failed(status)).openSettings).toBeNull();
    }
  });
});
