// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useJourneyMapOverlay } from './useJourneyMapOverlay';
import { fitJourneyFrame, createJourneyMarkers } from '../../utils/journeyMapLayers';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../utils/journeyMapLayers', () => ({
  setJourneyData: vi.fn(), setNetworkHidden: vi.fn(), createJourneyMarkers: vi.fn(() => ({ place: vi.fn(), remove: vi.fn() })),
  JOURNEY_SOURCE: 'journey-overlay-src', frameInView: vi.fn(() => true), syncLiveFix: vi.fn(() => null), fitJourneyFrame: vi.fn(), removeJourneyOverlay: vi.fn(),
}));
vi.mock('../../services/journeyPlanner/journeyOverlay', () => ({ buildJourneyOverlay: vi.fn(() => ({ frame: [[0, 0]], stops: [], badges: [], names: [], dest: { coord: [0, 0], name: 'D' } })) }));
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

  it('places the markers on creation, zoomend, moveend and a sheet size change, never on a live fix, and cleans up', () => {
    const map = makeMap();
    createJourneyMarkers.mockClear();
    const at = (position, sheetSize) => ({ ...trip(1), position, sheetSize });
    const mapRef = { current: map };
    const { rerender, unmount } = renderHook(({ o }) => useJourneyMapOverlay(mapRef, o), { initialProps: { o: at([1, 1], 'medium') } });
    const first = createJourneyMarkers.mock.results[0].value;
    expect(first.place).toHaveBeenCalledTimes(1);
    expect(first.place).toHaveBeenLastCalledWith({ view: 'trip', step: { legIndex: 1, kind: 'walk' }, sheetSize: 'medium' });
    act(() => { map.handlers.zoomend.forEach((f) => f({})); map.handlers.moveend.forEach((f) => f({})); });
    expect(first.place).toHaveBeenCalledTimes(3);
    rerender({ o: at([2, 2], 'medium') }); // a live fix
    expect(first.place).toHaveBeenCalledTimes(3);
    expect(createJourneyMarkers).toHaveBeenCalledTimes(1);
    rerender({ o: at([2, 2], 'large') }); // sheet size: markers are made again and placed
    expect(first.remove).toHaveBeenCalled();
    expect(createJourneyMarkers).toHaveBeenCalledTimes(2);
    expect(createJourneyMarkers.mock.results[1].value.place).toHaveBeenLastCalledWith(expect.objectContaining({ sheetSize: 'large' }));
    unmount();
    expect(createJourneyMarkers.mock.results[1].value.remove).toHaveBeenCalled();
    expect(map.handlers.zoomend).toEqual([]);
    expect(map.handlers.moveend.some((f) => f.name === 'place')).toBe(false);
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
