import { describe, it, expect } from 'vitest';
import {
  serviceDayOf, listDays, isExpired, resolveStopId, departuresFor, chipStart, lastDepartures, targetIndex, hourToMin, stepHour, HOURS, formatMinutes, timetableFill, serviceEnded,
} from './stationTimetable';
import ayoraCalendar from '../data/station-timetables/calendar.json';
import ayoraL5 from '../data/station-timetables/L5.json';
import ayoraL7 from '../data/station-timetables/L7.json';
import feedL3 from '../data/station-timetables/L3.json';
import feedL9 from '../data/station-timetables/L9.json';
import { keyOf, dateOfKey } from '../utils/dayKey';
import gtfs from '../data/gtfs_expanded.json';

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
  it('never expires a calendar with a weekdays fallback, and lists its days past the feed end (#245)', () => {
    const withWeekdays = { ...calendar, weekdays: { 2: ['W'] } };
    expect(isExpired(withWeekdays, at(2026, 9, 8, 12))).toBe(false);
    expect(listDays(withWeekdays, at(2026, 9, 5, 10))).toHaveLength(8);
    expect(departuresFor([l3], { ...calendar, weekdays: { 2: ['S'] } }, '1', '20260908').length).toBeGreaterThan(0); // a Tuesday past feedEnd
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
    expect(deps).toMatchObject([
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
  it('Leave now is today, now', () => {
    expect(chipStart('now', { deps, dayIndex: 2, now })).toEqual({ dayIndex: 0, min: 1090 });
  });
  it('Last is flagged and starts at the earliest last departure', () => {
    const r = chipStart('last', { deps: [{ min: 100, line: '3', headsign: 'X' }, { min: 200, line: '3', headsign: 'X' }, { min: 300, line: '3', headsign: 'X' }], dayIndex: 0, now });
    expect(r).toEqual({ dayIndex: 0, min: 300, last: true });
  });
});

describe('targetIndex', () => {
  const rows = [100, 200, 300, 400].map((min) => ({ min, line: '3', headsign: 'X' }));
  it('is the first row at or after the pick', () => {
    expect(targetIndex(rows, { dayIndex: 0, min: 250 })).toBe(2);
  });
  it('is -1 (bottom) after the last row', () => {
    expect(targetIndex(rows, { dayIndex: 0, min: 500 })).toBe(-1);
  });
  it('in Last mode is the earliest last departure', () => {
    expect(targetIndex(rows, { dayIndex: 0, min: 300, last: true })).toBe(3);
  });
});

describe('lastDepartures', () => {
  const mk = (line, headsign, mins) => mins.map((min) => ({ min, line, headsign }));
  it('takes only the last of each line, sorted by time', () => {
    const sort = (a) => a.sort((x, y) => x.min - y.min);
    const deps = sort([...mk('3', 'A', [100, 500, 900]), ...mk('3', 'B', [200, 600, 1000]), ...mk('5', 'A', [300, 700, 1100]), ...mk('5', 'B', [400, 800, 1200])]);
    expect(lastDepartures(deps).map((d) => d.min)).toEqual([1000, 1200]);
  });
  it('ignores a short-run headsign that only runs early (Last never lands at 05:00)', () => {
    const deps = [...mk('3', 'Alboraia', [300, 310]), ...mk('3', 'Aeroport', [320, 1400, 1450])].sort((x, y) => x.min - y.min);
    expect(lastDepartures(deps).map((d) => d.min)).toEqual([1450]);
  });
  it('leaves out a line whose trips here end hours before the line does (L5 morning trips via Machado)', () => {
    const deps = [
      { min: 400, line: '5', headsign: 'Alameda', start: 380, lineLast: 1420 },
      { min: 480, line: '5', headsign: 'Alameda', start: 460, lineLast: 1420 },
      { min: 1500, line: '3', headsign: 'Aeroport', start: 1480, lineLast: 1500 },
    ];
    expect(lastDepartures(deps).map((d) => d.line)).toEqual(['3']);
  });
  it('keeps such a line when it is the only one (line filter)', () => {
    expect(lastDepartures([{ min: 480, line: '5', headsign: 'A', start: 460, lineLast: 1420 }])).toHaveLength(1);
  });
  it('splits a line by direction (next stop)', () => {
    const deps = [
      { min: 1400, line: '3', headsign: 'Aeroport', next: '65' }, { min: 1450, line: '3', headsign: 'Aeroport', next: '65' },
      { min: 1500, line: '3', headsign: 'Rafelbunyol', next: '67' }, { min: 1550, line: '3', headsign: 'Rafelbunyol', next: '67' },
    ];
    expect(lastDepartures(deps).map((d) => d.min)).toEqual([1450, 1550]);
  });
  it('ignores an earlier trip hours before the last one (lone L8 morning trip at Canyamelar)', () => {
    expect(lastDepartures(mk('8', 'X', [455, 1329])).map((d) => d.min)).toEqual([1329]);
  });
  it('keeps a group with one departure', () => {
    expect(lastDepartures(mk('3', 'A', [100]))).toHaveLength(1);
  });
  it('returns [] for an empty list', () => {
    expect(lastDepartures([])).toEqual([]);
  });
});

describe('generated data: Last at Machado (stop_id 66)', () => {
  it('lands after midnight on a Saturday, not on the morning L5/L7 trips', () => {
    const deps = departuresFor([ayoraL5, ayoraL7, feedL3, feedL9], ayoraCalendar, '66', '20261219');
    const last = lastDepartures(deps);
    expect(last[0].min).toBeGreaterThan(1440);
    expect(new Set(last.map((d) => d.line))).toEqual(new Set(['3', '9']));
  });
});

describe('Metro holidays in the bundled calendar', () => {
  // Only the dates the bundled feed holds, so a refresh past a holiday changes nothing here.
  it('25 December, 1 January and 6 January have their own services, not those of the same weekday a week before or after', () => {
    for (const key of Object.keys(ayoraCalendar.dates).filter((k) => /(1225|0101|0106)$/.test(k))) {
      for (const n of [-7, 7]) {
        const d = dateOfKey(key); d.setDate(d.getDate() + n);
        const other = ayoraCalendar.dates[keyOf(d)];
        if (other) expect(other, key).not.toEqual(ayoraCalendar.dates[key]);
      }
    }
  });
});

describe('every Metro Station against the bundled timetables', () => {
  const lines = Object.values(import.meta.glob('../data/station-timetables/L*.json', { eager: true, import: 'default' }));
  const stations = gtfs.features.filter((f) => f.geometry.type === 'Point' && f.properties.type === 'station').map((f) => f.properties);
  it('lists the 144 Stations of the map, Fira València (trade-fair trains only, ADR-0003) the only one without a timetable', () => {
    expect(stations).toHaveLength(144);
    expect(stations.filter((p) => p.fromOverlay).map((p) => p.name)).toEqual(['Fira València']);
  });
  it('resolves every other Station to a stop that has departures on an ordinary Tuesday', () => {
    const tuesday = Object.keys(ayoraCalendar.dates).sort().find((k) => dateOfKey(k).getDay() === 2 && !/(1225|0101|0106|1208)$/.test(k));
    const bad = stations.filter((p) => !p.fromOverlay).filter((p) => {
      const id = resolveStopId(ayoraCalendar, p);
      return id === null || departuresFor(lines, ayoraCalendar, id, tuesday).length === 0;
    }).map((p) => p.name);
    expect(bad).toEqual([]);
  });
});

describe('generated data for Ayora (stop_id 122)', () => {
  it('resolves by id and name against the feed', () => {
    expect(resolveStopId(ayoraCalendar, { stop_id: '122', name: 'Ayora' })).toBe('122');
  });
  it('lists the 216 departures GTFS gives lines 5 and 7 on Sat 2026-12-19', () => {
    const deps = departuresFor([ayoraL5, ayoraL7], ayoraCalendar, '122', '20261219');
    expect(deps).toHaveLength(216);
    expect(formatMinutes(deps[0].min)).toBe('05:36');
    expect(formatMinutes(deps[deps.length - 1].min)).toBe('02:21');
    expect(deps.map((d) => d.min)).toEqual([...deps.map((d) => d.min)].sort((a, b) => a - b));
  });
  it('ends on the feed end date', () => {
    expect(ayoraCalendar.feedEnd).toBe('20270630');
  });
});

describe('timetableFill (Now tab, next 2 h)', () => {
  // Trains at Xàtiva every 10 min from 10:00 (L3 to Colón), every 30 min from 10:00 (L5 to Aragó).
  const fillCal = { feedEnd: '20260907', dates: { 20260906: ['S'], 20260907: ['S'] }, stops: calendar.stops };
  const f3 = { line: '3', patterns: [{ h: 'Colón', s: '1 2 3', o: '0 3 6' }], starts: { S: { 0: [597, ...Array(20).fill(10)] } } };
  const f5 = { line: '5', patterns: [{ h: 'Aragó', s: '3 2 1', o: '0 4 8' }], starts: { S: { 0: [596, 30, 30, 30, 30] } } };
  const now = at(2026, 9, 6, 10, 0); // minute 600
  const fill = (arrivals, lines = [f3], cal = fillCal, when = now) => timetableFill(lines, cal, '2', arrivals, when);
  const mins = (rows) => rows.map((r) => r.min);

  it('gives every scheduled time from now to now + 120 min when nothing is live (window end inclusive)', () => {
    const rows = fill([]);
    expect(rows[0]).toMatchObject({ min: 600, line: '3', headsign: 'Colón' });
    expect(mins(rows)).toEqual(Array.from({ length: 13 }, (_, i) => 600 + i * 10));
  });

  it('skips times earlier than the group latest live arrival + 2 min', () => {
    // Live at 10:25 -> keep >= 10:27 -> 10:30 onwards.
    expect(mins(fill([{ line: '3', destination: 'Colón', seconds: 600 }, { line: '3', destination: 'Colón', seconds: 1500 }]))[0]).toBe(630);
    // Live at 10:28 -> threshold 10:30 is kept (not earlier than).
    expect(mins(fill([{ line: '3', destination: 'Colón', seconds: 1680 }]))[0]).toBe(630);
  });

  it('matches destinations ignoring accents and case', () => {
    expect(mins(fill([{ line: '3', destination: 'COLON', seconds: 1500 }]))[0]).toBe(630);
  });

  it('dedupes per group: a group without live trains is not touched by another group', () => {
    const rows = fill([{ line: '3', destination: 'Colón', seconds: 3600 }], [f3, f5]);
    expect(rows.filter((r) => r.line === '5').map((r) => r.min)).toEqual([600, 630, 660, 690, 720]);
    expect(Math.min(...mins(rows.filter((r) => r.line === '3')))).toBe(670); // live at 11:00 + 2 min
  });

  it('falls back to grouping by line when the live destination matches no headsign', () => {
    const rows = fill([{ line: '3', destination: 'Estació Colón (via X)', seconds: 1500 }]);
    expect(mins(rows)[0]).toBe(630);
  });

  it('crosses midnight and into the next Service Day', () => {
    const cal = { feedEnd: '20260907', dates: { 20260905: ['S'], 20260906: ['T'] }, stops: calendar.stops };
    const l = { line: '3', patterns: [{ h: 'Colón', s: '1 2 3', o: '0 3 6' }], starts: { S: { 0: [1697, 60] }, T: { 0: [287, 60, 600] } } };
    // 03:30 on the 6th is minute 1650 of Service Day 20260905: window 1650..1770.
    const rows = timetableFill([l], cal, '2', [], at(2026, 9, 6, 3, 30));
    expect(mins(rows)).toEqual([1700, 1730, 1760]);
    expect(formatMinutes(rows[0].min)).toBe('04:20');
  });

  it('returns nothing for an expired feed, a missing stop, or an empty window', () => {
    expect(fill([], [f3], { ...fillCal, feedEnd: '20260905' })).toEqual([]);
    expect(timetableFill([f3], fillCal, null, [], now)).toEqual([]);
    expect(fill([], [f3], fillCal, at(2026, 9, 6, 20, 0))).toEqual([]);
    expect(fill([], [])).toEqual([]);
  });
});

const now = new Date(2026, 10, 28, 10, 0);
const d = (...mins) => mins.map((min) => ({ min, line: '1' }));

describe('hourToMin', () => {
  it('maps 00-03 into the previous Service Day', () => {
    expect(hourToMin(4)).toBe(240);
    expect(hourToMin(23)).toBe(1380);
    expect(hourToMin(0)).toBe(1440);
    expect(hourToMin(3)).toBe(1620);
  });
  it('lists hours 04..23 then 00..03', () => {
    expect(HOURS[0]).toBe(4);
    expect(HOURS[19]).toBe(23);
    expect(HOURS.slice(20)).toEqual([0, 1, 2, 3]);
  });
});

describe('stepHour', () => {
  const vis = d(300, 600, 1500);
  it('drops the last flag', () => {
    expect(stepHour(1, { dayIndex: 0, min: 600, last: true }, vis, d(310), null, now)).not.toHaveProperty('last');
    expect(stepHour(-1, { dayIndex: 1, min: 320, last: true }, vis, null, d(100, 1400, 1500), now)).not.toHaveProperty('last');
  });
  it('steps within the day', () => {
    expect(stepHour(1, { dayIndex: 0, min: 600 }, vis, d(310), null, now)).toEqual({ dayIndex: 0, min: 660 });
    expect(stepHour(-1, { dayIndex: 0, min: 600 }, vis, d(310), null, now)).toEqual({ dayIndex: 0, min: 540 });
  });
  it('+1h past the last departure rolls to the next day first departure', () => {
    expect(stepHour(1, { dayIndex: 0, min: 1500 }, vis, d(310, 400), null, now)).toEqual({ dayIndex: 1, min: 310 });
  });
  it('+1h with no next day is disabled', () => {
    expect(stepHour(1, { dayIndex: 2, min: 1500 }, vis, null, d(1), now)).toBeNull();
  });
  it('-1h before the first departure rolls to the previous day last start', () => {
    expect(stepHour(-1, { dayIndex: 1, min: 320 }, vis, null, d(100, 1400, 1500), now)).toEqual({ dayIndex: 0, min: 1500 });
  });
  it('-1h on day 0 clamps at 0', () => {
    expect(stepHour(-1, { dayIndex: 0, min: 30 }, vis, null, null, now)).toEqual({ dayIndex: 0, min: 0 });
  });
});

describe('serviceEnded', () => {
  // Xàtiva (stop 2) departures: 10:03 and 18:03.
  const cal = { feedEnd: '20260907', dates: { 20260906: ['S'], 20260907: ['S'], 20260910: ['T'] }, stops: { 1: 'Aragó', 2: 'Xàtiva', 3: 'Colón' } };
  const line = { line: '3', patterns: [{ h: 'Colón', s: '1 2 3', o: '0 3 6' }], starts: { S: { 0: [600, 480] } } };
  const lines = [line];
  const ended = (d, stop = '2', ls = lines, c = cal) => serviceEnded(ls, c, stop, d);

  it('is false before the first departure and between departures', () => {
    expect(ended(at(2026, 9, 6, 5, 0))).toBe(false);
    expect(ended(at(2026, 9, 6, 12, 0))).toBe(false);
  });
  it('stays false for 10 minutes after the last departure, then is true', () => {
    expect(ended(at(2026, 9, 6, 18, 13))).toBe(false);
    expect(ended(at(2026, 9, 6, 18, 14))).toBe(true);
    expect(ended(at(2026, 9, 6, 23, 0))).toBe(true);
  });
  it('counts the small hours to the previous Service Day', () => {
    expect(ended(at(2026, 9, 7, 0, 30))).toBe(true);
    expect(ended(at(2026, 9, 7, 3, 59))).toBe(true);
  });
  it('is false again at the 04:00 rollover, before the first departure', () => {
    expect(ended(at(2026, 9, 7, 4, 0))).toBe(false);
  });
  it('is false when it cannot know', () => {
    expect(ended(at(2026, 9, 8, 12, 0))).toBe(false); // feed expired
    expect(ended(at(2026, 9, 6, 23, 0), '9')).toBe(false); // unknown stop
    expect(ended(at(2026, 9, 6, 23, 0), '3')).toBe(false); // only a terminus
    expect(ended(at(2026, 9, 6, 23, 0), null)).toBe(false);
    expect(ended(at(2026, 9, 6, 23, 0), '2', [])).toBe(false);
    expect(ended(at(2026, 9, 5, 23, 0))).toBe(false); // no services that day in the calendar
  });
  it('counts a known stop with no departures today as ended', () => {
    expect(ended(at(2026, 9, 10, 12, 0), '2', lines, { ...cal, feedEnd: '20260915' })).toBe(true);
  });
});

describe('the bundled calendar', () => {
  it('has a service on every date from its first date to feedEnd (a hole shows "No more trains this day")', () => {
    const first = Object.keys(ayoraCalendar.dates).sort()[0];
    const missing = [];
    for (const d = dateOfKey(first); keyOf(d) <= ayoraCalendar.feedEnd; d.setDate(d.getDate() + 1)) {
      if (!ayoraCalendar.dates[keyOf(d)]?.length) missing.push(keyOf(d));
    }
    expect(missing).toEqual([]);
  });
});
