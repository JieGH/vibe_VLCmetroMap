import { describe, it, expect, vi, afterEach } from 'vitest';
import { serviceMs } from './renfeBoardTime';
import { clockAt } from './countdownHeat';
import { formatClock } from '../services/journeyPlanner/journeyShape';

const zone = process.env.TZ;
afterEach(() => { vi.useRealTimers(); if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

describe('serviceMs (#315)', () => {
  it('writes the clock of the Service Day like formatClock, also past midnight, and keeps minutes 60 s apart', () => {
    for (const min of [0, 59, 600, 1439, 1440, 1500, 2879]) {
      expect(clockAt(serviceMs(min))).toBe(formatClock(min));
      expect(serviceMs(min + 1) - serviceMs(min)).toBe(60000);
    }
  });

  it('keeps the clock right after the phone changes its time zone, and on the day the clocks change', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-03-29T10:00:00Z') }); // Spain goes to summer time this day
    for (const tz of ['Europe/London', 'Europe/Madrid']) {
      process.env.TZ = tz;
      expect(clockAt(serviceMs(600))).toBe('10:00');
    }
  });
});
