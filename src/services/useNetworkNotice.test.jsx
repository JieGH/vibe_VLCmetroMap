// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { emtRefusal } from './emtArrivalService';
import { refreshCountry } from './regionCheck';
import { useNetworkNotice } from './useNetworkNotice';

vi.mock('./regionCheck', () => ({ refreshCountry: vi.fn(), useOutsideSpain: () => false }));

// A VPN switched on during a visit sends no event; the refusal it causes does.
it('asks for the country when a live service starts refusing, once', () => {
  let refused = false; let tell;
  vi.spyOn(emtRefusal, 'isRefused').mockImplementation(() => refused);
  vi.spyOn(emtRefusal, 'subscribe').mockImplementation((fn) => { tell = fn; return () => {}; });
  renderHook(() => useNetworkNotice());
  expect(refreshCountry).not.toHaveBeenCalled();
  refused = true;
  act(() => tell());
  act(() => tell());
  expect(refreshCountry).toHaveBeenCalledTimes(1);
});
