// @vitest-environment jsdom
// A failed lazy load must not be cached for the session: the next mount retries.
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ calls: 0 }));
vi.mock('./metrobus/stops.json', () => {
  if (h.calls++ === 0) throw new Error('chunk failed');
  return { default: [{ stopCode: '9001', coordinates: [-0.44, 39.5], lines: ['161'] }] };
});
const { useMetrobus } = await import('./useMetrobus');

describe('MetroBus lazy load retry', () => {
  it('loads on a later mount after the first load failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = renderHook(() => useMetrobus());
    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(first.result.current).toBeNull();
    first.unmount();
    const second = renderHook(() => useMetrobus());
    await waitFor(() => expect(second.result.current).not.toBeNull());
  });
});
