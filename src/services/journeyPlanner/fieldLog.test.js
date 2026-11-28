import { describe, it, expect, vi } from 'vitest';
import { createWalkLog } from './fieldLog';

describe('walk field log', () => {
  it('logs the estimate against the real walk time once', () => {
    const log = vi.fn();
    let t = 0;
    const walk = createWalkLog({ enabled: true, log, now: () => t });
    walk.start(4, 260);
    walk.start(9, 999); // a second start is ignored
    t = 330000;
    walk.finish();
    walk.finish();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[journey walk]', { estimatedMin: 4, actualMin: 5.5, metres: 260 });
  });

  it('logs nothing when the flag is off', () => {
    const log = vi.fn();
    const walk = createWalkLog({ enabled: false, log });
    walk.start(4, 260);
    walk.finish();
    expect(log).not.toHaveBeenCalled();
  });
});
