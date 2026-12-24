// @vitest-environment jsdom
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { visibleInterval } from './visibleInterval';

let hidden = false;
const setHidden = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});
afterEach(() => vi.useRealTimers());

it('a return after the period has passed runs one round and restarts the interval, so the next tick is a full period later', () => {
  const tick = vi.fn(); const stop = visibleInterval(tick, 20000);
  vi.advanceTimersByTime(5000); setHidden(true);
  vi.advanceTimersByTime(54000); setHidden(false); // 59 s
  expect(tick).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000); // 60 s
  expect(tick).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(19000); // 79 s
  expect(tick).toHaveBeenCalledTimes(2);
  stop();
});

it('a return younger than the period runs nothing and leaves the interval alone', () => {
  const tick = vi.fn(); const stop = visibleInterval(tick, 20000);
  vi.advanceTimersByTime(10000); setHidden(true);
  vi.advanceTimersByTime(8000); setHidden(false); // 18 s, the last round was at 0
  expect(tick).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2000); // 20 s, still on time
  expect(tick).toHaveBeenCalledTimes(1);
  stop();
});

it('quick toggles after a round run nothing and the interval still ticks when due', () => {
  const tick = vi.fn(); const stop = visibleInterval(tick, 20000);
  vi.advanceTimersByTime(20000); // round at 20 s
  for (let i = 0; i < 10; i += 1) { setHidden(true); vi.advanceTimersByTime(40); setHidden(false); vi.advanceTimersByTime(40); }
  expect(tick).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(19200); // 40 s
  expect(tick).toHaveBeenCalledTimes(2);
  stop();
});
