// @vitest-environment jsdom
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useJourneyPlan } from './useJourneyPlan';
import { planJourney } from '../../services/journeyPlanner';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => ({ journeys: [] })) }));

const origin = { kind: 'user', name: 'Me', coordinates: [-0.34, 39.46] };
const dest = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };

describe('useJourneyPlan replan', () => {
  it('plans again from the given coordinates and keeps the old plan on screen meanwhile', async () => {
    const first = { journeys: [{ id: 'old' }] };
    const second = { journeys: [{ id: 'new' }] };
    let release;
    planJourney.mockResolvedValueOnce(first).mockImplementationOnce(() => new Promise((r) => { release = () => r(second); }));
    const { result } = renderHook(() => useJourneyPlan(origin, dest));
    await waitFor(() => expect(result.current.plan).toBe(first));
    act(() => result.current.replan([-0.35, 39.465]));
    expect(result.current.plan).toBe(first); // not cleared while planning
    await waitFor(() => expect(planJourney).toHaveBeenCalledTimes(2));
    expect(planJourney.mock.calls[1][0].coordinates).toEqual([-0.35, 39.465]);
    await act(async () => release());
    expect(result.current.plan).toBe(second);
  });
});

describe('useJourneyPlan clock (#279)', () => {
  it('plannedAtWallMs is the start of the minute the plan was asked for, not when it resolved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 50));
    planJourney.mockImplementationOnce(async () => { vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 58)); return { journeys: [] }; });
    const { result } = renderHook(() => useJourneyPlan(origin, dest));
    await waitFor(() => expect(result.current.plan).not.toBeNull());
    vi.useRealTimers();
    expect(result.current.plannedAtWallMs).toBe(new Date(2026, 11, 22, 10, 0, 0).getTime());
    expect(planJourney.mock.calls.at(-1)[2].getTime()).toBe(new Date(2026, 11, 22, 10, 0, 50).getTime());
  });
});
