import { describe, it, expect } from 'vitest';
import { onBoard } from './flightBoard.js';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 23, 12, 0);
const flight = (o) => ({ scheduled: T, expected: T, status: 'scheduled', ...o });
const stays = (f, at) => onBoard([f], at).length === 1;

describe('flights leaving the Flight Board (ADR-0027 decision 9)', () => {
  it('a departed flight leaves 15 minutes after it left (its expected time)', () => {
    const f = flight({ status: 'departed', expected: T + 10 * MIN });
    expect(stays(f, T + 24 * MIN)).toBe(true);
    expect(stays(f, T + 25 * MIN)).toBe(false);
  });

  it('an arrival leaves 30 minutes after its bags, read as its expected time', () => {
    for (const status of ['bags', 'finished']) {
      const f = flight({ status });
      expect(stays(f, T + 29 * MIN)).toBe(true);
      expect(stays(f, T + 30 * MIN)).toBe(false);
    }
  });

  it('a Cancelled Flight leaves 2 hours after its scheduled time', () => {
    const f = flight({ status: 'cancelled', expected: null, delay: null });
    expect(stays(f, T + 119 * MIN)).toBe(true);
    expect(stays(f, T + 120 * MIN)).toBe(false);
  });

  it('every other flight stays, however late', () => {
    for (const status of ['scheduled', 'delayed', 'boarding', 'closed', 'air', 'landed']) expect(stays(flight({ status }), T + 9 * 60 * MIN)).toBe(true);
  });
});
