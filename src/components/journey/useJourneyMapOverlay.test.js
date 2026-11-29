// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useJourneyMapOverlay } from './useJourneyMapOverlay';
import { fitJourneyFrame, placeJourneyLabels } from '../../utils/journeyMapLayers';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../utils/journeyMapLayers', () => ({
  setJourneyData: vi.fn(), setNetworkHidden: vi.fn(), createJourneyLabelMarker: vi.fn(() => ({ remove: vi.fn() })), placeJourneyLabels: vi.fn(),
  JOURNEY_SOURCE: 'journey-overlay-src', frameInView: vi.fn(() => true), syncLiveFix: vi.fn(() => null), fitJourneyFrame: vi.fn(), removeJourneyOverlay: vi.fn(),
}));
vi.mock('../../services/journeyPlanner/journeyOverlay', () => ({ buildJourneyOverlay: vi.fn(() => ({ frame: [[0, 0]], labels: [] })) }));
const NO_ROUTES = new Map(); // stable, like the real hook's state
vi.mock('./useJourneyRoutes', () => ({ useJourneyRoutes: () => NO_ROUTES }));

const journey = SAMPLE_JOURNEY_PLAN.journeys[0];
const trip = (legIndex) => ({ journey, view: 'trip', step: { legIndex, kind: 'walk' }, position: null });

const makeMap = () => {
  const handlers = {};
  return {
    handlers,
    on: (n, f) => { (handlers[n] ??= []).push(f); },
    off: (n, f) => { handlers[n] = (handlers[n] ?? []).filter((h) => h !== f); },
    once: (n, f) => { (handlers[n] ??= []).push(f); },
    getSource: () => ({}),
  };
};
const hand = (map) => { map.handlers.movestart.forEach((f) => f({ originalEvent: {} })); map.handlers.moveend.forEach((f) => f({})); };

describe('On trip follow', () => {
  beforeEach(() => { vi.useFakeTimers(); fitJourneyFrame.mockClear(); });

  it('a hand gesture pauses re-framing on step change; recenter resumes it', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o, tick }) => useJourneyMapOverlay(mapRef, o, tick), { initialProps: { o: trip(0), tick: 0 } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);

    act(() => hand(map));
    rerender({ o: trip(1), tick: 0 });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1); // step changed, still paused

    rerender({ o: trip(1), tick: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    rerender({ o: trip(2), tick: 1 });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(3); // following again
  });

  it('recenter frames the current position, and a live fix alone neither rebuilds nor refits', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const at = (position) => ({ ...trip(0), position });
    const { rerender } = renderHook(({ o, tick }) => useJourneyMapOverlay(mapRef, o, tick), { initialProps: { o: at([1, 1]), tick: 0 } });
    const builds = buildJourneyOverlay.mock.calls.length;
    const fits = fitJourneyFrame.mock.calls.length;
    rerender({ o: at([2, 2]), tick: 0 });
    expect(buildJourneyOverlay.mock.calls.length).toBe(builds);
    expect(fitJourneyFrame.mock.calls.length).toBe(fits);
    rerender({ o: at([3, 3]), tick: 1 });
    expect(fitJourneyFrame.mock.calls.length).toBe(fits + 1);
    expect(buildJourneyOverlay.mock.lastCall[0].position).toEqual([3, 3]);
  });

  it('places the labels on creation and on zoomend and moveend, with the step, and stops on cleanup', () => {
    const map = makeMap();
    buildJourneyOverlay.mockReturnValueOnce({ frame: [[0, 0]], labels: [{ coord: [1, 1], role: 'board' }] });
    placeJourneyLabels.mockClear();
    const { unmount } = renderHook(() => useJourneyMapOverlay({ current: map }, trip(1)));
    expect(placeJourneyLabels).toHaveBeenCalledTimes(1);
    expect(placeJourneyLabels.mock.lastCall[3]).toMatchObject({ step: { legIndex: 1, kind: 'walk' } });
    act(() => { map.handlers.zoomend.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    expect(placeJourneyLabels.mock.calls.length).toBeGreaterThanOrEqual(3);
    unmount();
    expect(map.handlers.zoomend).toEqual([]);
    expect(map.handlers.moveend.filter((f) => f.name === 'place')).toEqual([]);
  });

  it('programmatic camera moves do not pause', () => {
    const map = makeMap();
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay({ current: map }, o), { initialProps: { o: trip(0) } });
    act(() => { map.handlers.movestart.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    rerender({ o: trip(1) });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
  });

  it('refits with the new sheet size when the user changes it', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: { ...trip(0), sheetSize: 'large' } } });
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(map, expect.anything(), { view: 'trip', sheetSize: 'large' });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2);
    expect(fitJourneyFrame).toHaveBeenLastCalledWith(map, expect.anything(), { view: 'trip', sheetSize: 'min' });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(2); // same size: no refit
  });

  it('a size change while paused does not refit', () => {
    const map = makeMap();
    const mapRef = { current: map };
    const { rerender } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: trip(0) } });
    act(() => hand(map));
    act(() => { vi.advanceTimersByTime(1000); });
    rerender({ o: { ...trip(0), sheetSize: 'min' } });
    expect(fitJourneyFrame).toHaveBeenCalledTimes(1);
  });
});
