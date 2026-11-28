import { describe, it, expect } from 'vitest';
import {
  serviceDayOf, listDays, isExpired, resolveStopId, departuresFor, chipStart, formatMinutes,
} from './stationTimetable';
import ayoraCalendar from '../data/station-timetables/calendar.json';
import ayoraL5 from '../data/station-timetables/L5.json';
import ayoraL7 from '../data/station-timetables/L7.json';

// Local-time dates: the Service Day follows the rider's wall clock.
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi);

// Two stops, two lines sharing Xàtiva. L3 runs A -> X -> B, with a 24:xx departure on service 'S'.
const calendar = {
  feedEnd: '20260907',
  dates: { 20260905: ['S'], 20260906: ['S'], 20260907: ['S'] },
  stops: { 1: 'Aragó', 2: 'Xàtiva', 3: 'Colón' },
};
const l3 = {
  line: '3',
  patterns: [{ h: 'Colón', s: '1 2 3', o: '0 3 6' }],
  starts: { S: { 0: [300, 60, 1380, 60] } }, // delta-encoded: 300, 360, 1740, 1800
};
const l5 = {
  line: '5',
  patterns: [{ h: 'Aragó', s: '3 2 1', o: '0 4 8' }],
  starts: { S: { 0: [1400] } },
};

describe('serviceDayOf', () => {
  it('treats the small hours as the previous Service Day', () => {
    expect(serviceDayOf(at(2026, 9, 6, 1, 30))).toEqual({ key: '20260905', minutes: 25 * 60 + 30 });
  });
  it('keeps daytime on the calendar day', () => {
    expect(serviceDayOf(at(2026, 9, 6, 4, 0))).toEqual({ key: '20260906', minutes: 240 });
    expect(serviceDayOf(at(2026, 9, 6, 3, 59)).key).toBe('20260905');
  });
});

describe('listDays', () => {
  it('lists today plus seven days', () => {
    const days = listDays({ ...calendar, feedEnd: '20261231' }, at(2026, 9, 5, 10));
    expect(days.map((d) => d.key)).toEqual(['20260905', '20260906', '20260907', '20260908', '20260909', '20260910', '20260911', '20260912']);
  });
  it('stops at the feed end', () => {
    expect(listDays(calendar, at(2026, 9, 5, 10)).map((d) => d.key)).toEqual(['20260905', '20260906', '20260907']);
  });
  it('starts from yesterday when it is still the previous Service Day', () => {
    expect(listDays(calendar, at(2026, 9, 6, 2, 0))[0].key).toBe('20260905');
  });
});

describe('isExpired', () => {
  it('is false while the Service Day is inside the feed', () => {
    expect(isExpired(calendar, at(2026, 9, 7, 12))).toBe(false);
  });
  it('is true once the Service Day is past the feed end', () => {
    expect(isExpired(calendar, at(2026, 9, 8, 12))).toBe(true);
    expect(isExpired(calendar, at(2026, 9, 8, 2))).toBe(false); // still Sept 7's Service Day
  });
});

describe('resolveStopId', () => {
  it('accepts a stop_id whose feed name matches the station', () => {
    expect(resolveStopId(calendar, { stop_id: '2', name: 'Xàtiva' })).toBe('2');
  });
  it('falls back to the feed name when the id is missing or names a different stop', () => {
    expect(resolveStopId(calendar, { name: 'Xàtiva' })).toBe('2');
    expect(resolveStopId(calendar, { stop_id: '1', name: 'Xàtiva' })).toBe('2');
  });
  it('returns null for an unknown station', () => {
    expect(resolveStopId(calendar, { name: 'Nowhere' })).toBeNull();
  });
});

describe('departuresFor', () => {
  const deps = departuresFor([l3, l5], calendar, '2', '20260905');
  it('merges lines and sorts by time, with 24:xx past midnight', () => {
    expect(deps).toEqual([
      { min: 303, line: '3', headsign: 'Colón' },
      { min: 363, line: '3', headsign: 'Colón' },
      { min: 1404, line: '5', headsign: 'Aragó' },
      { min: 1743, line: '3', headsign: 'Colón' },
      { min: 1803, line: '3', headsign: 'Colón' },
    ]);
  });
  it('omits a train that terminates at the station', () => {
    expect(departuresFor([l3], calendar, '3', '20260905')).toEqual([]);
  });
  it('is empty on a day with no service', () => {
    expect(departuresFor([l3], calendar, '2', '20260904')).toEqual([]);
  });
});

describe('formatMinutes', () => {
  it('wraps past midnight', () => {
    expect(formatMinutes(1581)).toBe('02:21');
    expect(formatMinutes(336)).toBe('05:36');
  });
});

describe('chipStart', () => {
  const deps = departuresFor([l3, l5], calendar, '2', '20260905');
  const now = at(2026, 9, 5, 18, 10); // 1090
  it('First trains starts at the first departure of the selected day', () => {
    expect(chipStart('first', { deps, dayIndex: 1, now })).toEqual({ dayIndex: 1, min: 303 });
  });
  it('In 1 hour is today, now + 60', () => {
    expect(chipStart('hour', { deps, dayIndex: 2, now })).toEqual({ dayIndex: 0, min: 1150 });
  });
  it('Leave now is today, now', () => {
    expect(chipStart('now', { deps, dayIndex: 2, now })).toEqual({ dayIndex: 0, min: 1090 });
  });
  it('Last trains starts at 23:30 when service runs past it', () => {
    expect(chipStart('last', { deps, dayIndex: 0, now })).toEqual({ dayIndex: 0, min: 1410 });
  });
  it('Last trains starts at the final 5 when service ends before 23:30', () => {
    const early = [300, 320, 340, 360, 380, 400, 420].map((min) => ({ min, line: '3', headsign: 'X' }));
    expect(chipStart('last', { deps: early, dayIndex: 0, now })).toEqual({ dayIndex: 0, min: 340 });
  });
  it('Last trains with fewer than 5 trains starts at the first', () => {
    expect(chipStart('last', { deps: early1(), dayIndex: 0, now }).min).toBe(300);
  });
});
const early1 = () => [{ min: 300, line: '3', headsign: 'X' }];

describe('generated data for Ayora (stop_id 122)', () => {
  it('resolves by id and name against the feed', () => {
    expect(resolveStopId(ayoraCalendar, { stop_id: '122', name: 'Ayora' })).toBe('122');
  });
  it('lists the 212 departures GTFS gives lines 5 and 7 on 2026-09-05', () => {
    const deps = departuresFor([ayoraL5, ayoraL7], ayoraCalendar, '122', '20260905');
    expect(deps).toHaveLength(212);
    expect(formatMinutes(deps[0].min)).toBe('05:36');
    expect(formatMinutes(deps[deps.length - 1].min)).toBe('02:21');
    expect(deps.map((d) => d.min)).toEqual([...deps.map((d) => d.min)].sort((a, b) => a - b));
  });
  it('ends on the feed end date', () => {
    expect(ayoraCalendar.feedEnd).toBe('20261227');
  });
});
