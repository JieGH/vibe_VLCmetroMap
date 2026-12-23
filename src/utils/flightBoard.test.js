import { describe, it, expect } from 'vitest';
import { onBoard, flightKey } from './flightBoard.js';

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

  it('every other flight stays while it is under the 3 hour bound', () => {
    for (const status of ['scheduled', 'delayed', 'boarding', 'closed', 'air', 'landed']) expect(stays(flight({ status }), T + 170 * MIN)).toBe(true);
  });

  it('any flight that is not cancelled leaves 3 hours after its expected time, else its scheduled time', () => {
    for (const status of ['scheduled', 'delayed', 'closed', 'lastcall', 'landed', 'diverted', 'air']) {
      const f = flight({ status, scheduled: T, expected: T + 60 * MIN });
      expect(stays(f, T + 239 * MIN)).toBe(true);
      expect(stays(f, T + 240 * MIN)).toBe(false);
      const noExpected = flight({ status, expected: null });
      expect(stays(noExpected, T + 179 * MIN)).toBe(true);
      expect(stays(noExpected, T + 180 * MIN)).toBe(false);
    }
  });
});

describe('the board ends with the end of tomorrow, Madrid time (ADR-0027)', () => {
  const madrid = (iso) => Date.parse(iso);
  const later = (iso, now) => stays(flight({ scheduled: madrid(iso), expected: madrid(iso) }), madrid(now));

  it('drops the day after tomorrow, by scheduled time', () => {
    expect(later('2026-12-24T23:59:00+01:00', '2026-12-23T10:00:00+01:00')).toBe(true);
    expect(later('2026-12-25T00:01:00+01:00', '2026-12-23T10:00:00+01:00')).toBe(false);
  });

  it('moves with midnight', () => {
    expect(later('2026-12-25T00:01:00+01:00', '2026-12-23T23:59:00+01:00')).toBe(false);
    expect(later('2026-12-25T00:01:00+01:00', '2026-12-24T00:01:00+01:00')).toBe(true);
  });

  it('holds on the day the clocks go back (25 hours) and forward (23 hours)', () => {
    expect(later('2026-10-26T23:50:00+01:00', '2026-10-25T00:30:00+02:00')).toBe(true);
    expect(later('2026-10-27T00:10:00+01:00', '2026-10-25T00:30:00+02:00')).toBe(false);
    expect(later('2026-03-29T23:50:00+02:00', '2026-03-28T23:30:00+01:00')).toBe(true);
    expect(later('2026-03-30T00:10:00+02:00', '2026-03-28T23:30:00+01:00')).toBe(false);
    expect(later('2026-03-30T23:50:00+02:00', '2026-03-29T12:00:00+02:00')).toBe(true);
    expect(later('2026-03-31T00:10:00+02:00', '2026-03-29T12:00:00+02:00')).toBe(false);
  });
});

describe('flightKey', () => {
  it('does not depend on the order Aena sends a codeshare group in', () => {
    const a = flightKey({ no: 'VY7869', also: ['IB5867', 'AA1'], scheduled: T });
    expect(flightKey({ no: 'IB5867', also: ['AA1', 'VY7869'], scheduled: T })).toBe(a);
    expect(a).toBe(`AA1-${T}`);
    expect(flightKey({ no: 'VY1', scheduled: T })).toBe(`VY1-${T}`);
  });
});
