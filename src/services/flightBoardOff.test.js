// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { fetchServiceStatus } from './useServiceStatus';
import { useFlightBoardOff, setFlightBoardOff } from './flightBoardOff';

const answer = (body) => () => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
beforeEach(() => act(() => setFlightBoardOff(false)));

describe('the server off switch of the Flight Board', () => {
  it('turns on from flightBoard: false in the service status answer and off when the field is gone', async () => {
    const { result } = renderHook(() => useFlightBoardOff());
    expect(result.current).toBe(false);
    await act(() => fetchServiceStatus(answer({ networks: {}, flightBoard: false })));
    expect(result.current).toBe(true);
    await act(() => fetchServiceStatus(answer({ networks: {} })));
    expect(result.current).toBe(false);
  });
});
