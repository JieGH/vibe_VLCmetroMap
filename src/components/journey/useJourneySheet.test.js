// @vitest-environment jsdom
import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useJourneySheet } from './useJourneySheet';
import { JOURNEY_SHEET_MIN } from '../../utils/journeySheet';

const setup = (landscape = false, extra = {}) => {
  const onOverlayChange = vi.fn();
  const hook = renderHook(() => {
    const [isExpanded, setIsExpanded] = useState(false);
    return { isExpanded, sheet: useJourneySheet({ landscape, isExpanded, setIsExpanded, onOverlayChange, ...extra }) };
  });
  return { ...hook, onOverlayChange };
};
const last = (fn) => fn.mock.calls.at(-1)[0];

describe('useJourneySheet', () => {
  it('no journey screen: no height, no drag override, no handle click', () => {
    const { result } = setup();
    act(() => result.current.sheet.onOverlay(null));
    expect(result.current.sheet.height).toBeNull();
    expect(result.current.sheet.dragProps).toBeNull();
    expect(result.current.sheet.handleClick).toBeUndefined();
  });

  it.each(['list', 'detail', 'trip'])('%s starts at the current size and never forces a height', (view) => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.sheet.onOverlay({ view }));
    expect(result.current.sheet.height).toBeNull();
    expect(last(onOverlayChange).sheetSize).toBe('medium');
    expect(result.current.sheet.dragProps.allowDismiss).toBe(false);
  });

  it('drag moves one step: min, medium, large and back', () => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.sheet.onOverlay({ view: 'detail' }));
    act(() => result.current.sheet.dragProps.onExpand());
    expect(result.current.isExpanded).toBe(true);
    expect(last(onOverlayChange).sheetSize).toBe('large');
    expect(result.current.sheet.dragProps).toMatchObject({ isExpanded: true, canCollapse: true });
    act(() => result.current.sheet.dragProps.onCollapse());
    expect(last(onOverlayChange).sheetSize).toBe('medium');
    act(() => result.current.sheet.dragProps.onCollapse());
    expect(result.current.sheet.height).toBe(JOURNEY_SHEET_MIN);
    expect(last(onOverlayChange).sheetSize).toBe('min');
    expect(result.current.sheet.dragProps.canCollapse).toBe(false);
    act(() => result.current.sheet.dragProps.onExpand());
    expect(last(onOverlayChange).sheetSize).toBe('medium');
    expect(result.current.sheet.height).toBeNull();
  });

  it('a handle tap steps down from large and medium, and back up to medium from minimized', () => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.sheet.onOverlay({ view: 'trip' }));
    act(() => result.current.sheet.dragProps.onExpand()); // large
    act(() => result.current.sheet.handleClick());
    expect(last(onOverlayChange).sheetSize).toBe('medium');
    act(() => result.current.sheet.handleClick());
    expect(last(onOverlayChange).sheetSize).toBe('min');
    act(() => result.current.sheet.handleClick());
    expect(last(onOverlayChange).sheetSize).toBe('medium');
  });

  it('minimized resets when the journey UI closes, and landscape keeps its own layout', () => {
    const { result, onOverlayChange } = setup();
    act(() => result.current.sheet.onOverlay({ view: 'list' }));
    act(() => result.current.sheet.handleClick()); // medium -> min
    expect(last(onOverlayChange).sheetSize).toBe('min');
    act(() => result.current.sheet.onOverlay(null));
    act(() => result.current.sheet.onOverlay({ view: 'list' }));
    expect(last(onOverlayChange).sheetSize).toBe('medium');

    const land = setup(true);
    act(() => land.result.current.sheet.onOverlay({ view: 'trip' }));
    expect(land.result.current.sheet.height).toBeNull();
    expect(land.result.current.sheet.dragProps).toBeNull();
    expect(land.result.current.sheet.handleClick).toBeUndefined();
  });

  it('landscape on a trip: a swipe only asks End your trip?, it never collapses or ends the trip by itself', () => {
    const onClose = vi.fn();
    const { result } = setup(true, { onClose });
    act(() => result.current.sheet.onOverlay({ view: 'detail', onTrip: true }));
    const { confirmDismiss, ...rest } = result.current.sheet.dragProps;
    expect(rest).toEqual({});
    act(() => confirmDismiss());
    expect(onClose).not.toHaveBeenCalled();
    expect(result.current.sheet.endDialog).toBeTruthy();
    act(() => result.current.sheet.endDialog.onEnd());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('guard runs at once with no trip; on a trip it asks, Keep going does nothing, End trip runs it', () => {
    const { result } = setup();
    const action = vi.fn();
    act(() => result.current.sheet.guard(action));
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.sheet.endDialog).toBeFalsy();
    act(() => result.current.sheet.onOverlay({ view: 'detail', onTrip: true }));
    act(() => result.current.sheet.guard(action));
    expect(action).toHaveBeenCalledTimes(1);
    act(() => result.current.sheet.endDialog.onKeep());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.sheet.endDialog).toBeFalsy();
    act(() => result.current.sheet.guard(action));
    act(() => result.current.sheet.endDialog.onEnd());
    expect(action).toHaveBeenCalledTimes(2);
    expect(result.current.sheet.endDialog).toBeFalsy();
  });

  it('swipe-dismiss asks only on a trip', () => {
    const onClose = vi.fn();
    const { result } = setup(false, { onClose });
    act(() => result.current.sheet.onOverlay({ view: 'trip', onTrip: true }));
    expect(result.current.sheet.dragProps.allowDismiss).toBe(true);
    act(() => result.current.sheet.dragProps.confirmDismiss());
    expect(onClose).not.toHaveBeenCalled();
    act(() => result.current.sheet.endDialog.onEnd());
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => result.current.sheet.onOverlay({ view: 'detail', onTrip: false }));
    expect(result.current.sheet.dragProps.allowDismiss).toBe(false);
  });
});
