import { describe, it, expect, vi } from 'vitest';
import { guardTrip } from './tripGuard';

describe('guardTrip', () => {
  it('runs the action when no trip is active', () => {
    const action = vi.fn(() => 'ok'), ask = vi.fn();
    expect(guardTrip({ onTrip: false, source: 'map', action, ask })).toBe('ok');
    guardTrip({ onTrip: false, source: 'ui', action, ask });
    expect(action).toHaveBeenCalledTimes(2);
    expect(ask).not.toHaveBeenCalled();
  });
  it('ignores map taps on a trip', () => {
    const action = vi.fn(), ask = vi.fn();
    guardTrip({ onTrip: true, source: 'map', action, ask });
    expect(action).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });
  it('asks before a UI pick on a trip and does not run it yet', () => {
    const action = vi.fn(), ask = vi.fn();
    guardTrip({ onTrip: true, source: 'ui', action, ask });
    expect(ask).toHaveBeenCalledWith(action);
    expect(action).not.toHaveBeenCalled();
  });
});
