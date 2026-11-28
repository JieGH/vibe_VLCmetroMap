// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useJourneySheet } from './useJourneySheet';
import { JOURNEY_SHEET_HALF, JOURNEY_SHEET_PEEK } from '../../utils/journeySheet';

const setup = (landscape = false) => {
  const onOverlayChange = vi.fn();
  const hook = renderHook(() => useJourneySheet({ landscape, onOverlayChange }));
  return { ...hook, onOverlayChange };
};
const last = (fn) => fn.mock.calls.at(-1)[0];

describe('useJourneySheet', () => {
  it('list: no height, no drag override', () => {
    const { result } = setup();
    act(() => result.current.onOverlay(null));
    expect(result.current.height).toBeNull();
    expect(result.current.dragProps).toBeNull();
  });

  it('detail is half and never dismisses; trip toggles peek by handle tap and by drag', () => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.onOverlay({ view: 'detail' }));
    expect(result.current.height).toBe(JOURNEY_SHEET_HALF);
    expect(result.current.dragProps.allowDismiss).toBe(false);
    expect(result.current.handleClick).toBeUndefined();
    act(() => result.current.dragProps.onCollapse());
    expect(result.current.height).toBe(JOURNEY_SHEET_HALF); // detail has no peek

    act(() => result.current.onOverlay({ view: 'trip' }));
    act(() => result.current.handleClick());
    expect(result.current.height).toBe(JOURNEY_SHEET_PEEK);
    expect(last(onOverlayChange).peek).toBe(true); // the map re-frames for the new sheet size
    act(() => result.current.dragProps.onExpand());
    expect(result.current.height).toBe(JOURNEY_SHEET_HALF);
    act(() => result.current.dragProps.onCollapse());
    expect(result.current.height).toBe(JOURNEY_SHEET_PEEK);
  });

  it('peek resets when the trip ends, and landscape keeps its own layout', () => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.onOverlay({ view: 'trip' }));
    act(() => result.current.handleClick());
    act(() => result.current.onOverlay({ view: 'detail' }));
    act(() => result.current.onOverlay({ view: 'trip' }));
    expect(result.current.height).toBe(JOURNEY_SHEET_HALF);
    expect(last(onOverlayChange).peek).toBe(false);

    const land = setup(true);
    act(() => land.result.current.onOverlay({ view: 'trip' }));
    expect(land.result.current.height).toBeNull();
    expect(land.result.current.handleClick).toBeUndefined();
  });
});
