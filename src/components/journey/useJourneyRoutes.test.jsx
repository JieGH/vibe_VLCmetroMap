// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useJourneyRoutes, distanceToPolylineM } from './useJourneyRoutes';
import { resolveLegShape } from '../../services/journeyPlanner/journeyOverlay';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../services/journeyPlanner/journeyOverlay', () => ({ resolveLegShape: vi.fn() }));

const [journey, other] = SAMPLE_JOURNEY_PLAN.journeys;
const walk = journey.legs[0];
const street = [walk.from.coordinates, [-0.343, 39.4668], walk.to.coordinates];

describe('distanceToPolylineM', () => {
  it('is 0 on the line, about the offset beside it, Infinity without a line', () => {
    expect(distanceToPolylineM([[-0.34, 39.46], [-0.33, 39.46]], [-0.335, 39.46])).toBeCloseTo(0, 0);
    expect(distanceToPolylineM([[-0.34, 39.46], [-0.33, 39.46]], [-0.335, 39.4609])).toBeCloseTo(99.5, 0); // 0.0009 deg lat
    expect(distanceToPolylineM([], [0, 0])).toBe(Infinity);
  });
});

describe('useJourneyRoutes', () => {
  beforeEach(() => {
    resolveLegShape.mockReset();
    resolveLegShape.mockImplementation(async (leg) => (leg.type === 'walk' ? street : null));
  });

  it('resolves shapes per Leg and omits Legs without one', async () => {
    const { result } = renderHook(() => useJourneyRoutes(journey, null));
    await waitFor(() => expect(result.current.routes.get(0)).toBe(street));
    expect(result.current.routes.has(1)).toBe(false);
  });

  it('hands one shapeJobs promise per Leg to a second reader: coords, or null for a missing shape and a rejection', async () => {
    resolveLegShape.mockImplementation(async (leg, ...rest) => { if (leg.type === 'walk') return street; if (rest.length) return null; throw new Error('boom'); });
    const { result } = renderHook(() => useJourneyRoutes(journey, null));
    const got = await Promise.all(result.current.shapeJobs.current);
    expect(got[0]).toBe(street);
    expect(got[1]).toBeNull();
    expect(resolveLegShape).toHaveBeenCalledTimes(journey.legs.length);
  });

  it('drops results of a previous journey', async () => {
    let release;
    resolveLegShape.mockImplementation((leg) => (leg.type === 'walk' ? new Promise((r) => { release = () => r(street); }) : Promise.resolve(null)));
    const { result, rerender } = renderHook(({ j }) => useJourneyRoutes(j, null), { initialProps: { j: journey } });
    const release1 = release;
    rerender({ j: other });
    release1();
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.routes.has(0)).toBe(false);
  });

  it('does not re-route the first walk once the trip is past it', async () => {
    const far = [-0.35, 39.47];
    const { result, rerender, unmount } = renderHook(({ s }) => useJourneyRoutes(journey, far, s), { initialProps: { s: { legIndex: 1, kind: 'ride' } } });
    await waitFor(() => expect(result.current.routes.get(0)).toBe(street));
    await new Promise((r) => setTimeout(r, 20));
    expect(resolveLegShape).not.toHaveBeenCalledWith(walk, { from: far });
    resolveLegShape.mockResolvedValueOnce([far, walk.to.coordinates]); // a route from the fix ends the off-route state
    rerender({ s: { legIndex: 0, kind: 'walk' } }); // on the walk itself it still does
    await waitFor(() => expect(resolveLegShape).toHaveBeenCalledWith(walk, { from: far }));
    unmount();
  });

  it('re-routes the first walk only when the fix leaves the route, not on every fix', async () => {
    const { result, rerender } = renderHook(({ p }) => useJourneyRoutes(journey, p), { initialProps: { p: null } });
    await waitFor(() => expect(result.current.routes.get(0)).toBe(street));
    const calls = resolveLegShape.mock.calls.length;
    rerender({ p: street[1] }); // on the route
    rerender({ p: [street[1][0] + 0.00005, street[1][1]] }); // ~4 m off
    expect(resolveLegShape.mock.calls.length).toBe(calls);
    const fresh = [[-0.35, 39.47], walk.to.coordinates];
    resolveLegShape.mockResolvedValueOnce(fresh);
    rerender({ p: [-0.35, 39.47] }); // far away
    await waitFor(() => expect(result.current.routes.get(0)).toBe(fresh));
    expect(resolveLegShape).toHaveBeenLastCalledWith(walk, { from: [-0.35, 39.47] });
  });
});
