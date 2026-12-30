import { describe, it, expect } from 'vitest';
import { allNightOn } from '../utils/operatorNotices';

const days = ['20261231'];
const at = (iso) => new Date(iso); // Madrid is UTC+1 in winter
const FIRST = 5 * 60 + 30;

describe('allNightOn', () => {
  it('runs from 18:00 on the first day until the first train of the morning after', () => {
    expect(allNightOn(days, at('2026-12-31T16:59:00Z'), FIRST)).toBe(false);
    expect(allNightOn(days, at('2026-12-31T17:00:00Z'), FIRST)).toBe(true);
    expect(allNightOn(days, at('2027-01-01T01:00:00Z'), undefined)).toBe(true); // 02:00, still the Service Day of the 31st
    expect(allNightOn(days, at('2027-01-01T04:29:00Z'), FIRST)).toBe(true);
    expect(allNightOn(days, at('2027-01-01T04:30:00Z'), FIRST)).toBe(false);
    expect(allNightOn(days, at('2027-01-01T04:00:00Z'), undefined)).toBe(false); // no timetable: no morning to wait for
    expect(allNightOn(days, at('2027-01-01T17:00:00Z'), FIRST)).toBe(false);
    expect(allNightOn(days, at('2026-12-30T22:00:00Z'), FIRST)).toBe(false);
  });
});
