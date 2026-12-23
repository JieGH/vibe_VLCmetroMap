import { describe, it, expect } from 'vitest';
import { serviceMs } from './renfeBoardTime';
import { clockAt } from './countdownHeat';
import { formatClock } from '../services/journeyPlanner/journeyShape';

describe('serviceMs (#315)', () => {
  it('writes the clock of the Service Day like formatClock, also past midnight, and keeps minutes 60 s apart', () => {
    for (const min of [0, 59, 600, 1439, 1440, 1500, 2879]) {
      expect(clockAt(serviceMs(min))).toBe(formatClock(min));
      expect(serviceMs(min + 1) - serviceMs(min)).toBe(60000);
    }
  });
});
