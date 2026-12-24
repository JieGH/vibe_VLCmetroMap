import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import calendar from '../data/stop-timetables/calendar.json';
import fs from 'node:fs';
import { departuresFor, timetableFill } from './stationTimetable';
import { servicesOnDay, keyOf, dateOfKey } from '../utils/dayKey';

const { expandCalendar, weekdaysOf, splitCsvLine } = createRequire(import.meta.url)('../../scripts/build_stop_timetables.cjs');

describe('build_stop_timetables calendar expansion (#166)', () => {
  // 2026-11-09 is a Monday.
  const cal = [{ service_id: 'W', monday: '1', tuesday: '1', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '0', start_date: '20261109', end_date: '20261111' }];

  it('expands weekday flags between start and end date', () => {
    expect(expandCalendar(cal, [])).toEqual({ 20261109: ['W'], 20261110: ['W'] });
  });

  it('applies exceptions: 2 removes a day, 1 adds one', () => {
    const dates = expandCalendar(cal, [
      { service_id: 'W', date: '20261110', exception_type: '2' },
      { service_id: 'X', date: '20261112', exception_type: '1' },
    ]);
    expect(dates).toEqual({ 20261109: ['W'], 20261112: ['X'] });
  });

  it('weekdaysOf keeps the services of the last built date of each weekday (0 = Sunday), for days past feedEnd (#245)', () => {
    // 2026-11-09 Mon, 10 Tue, 16 Mon: the later Monday wins.
    expect(weekdaysOf({ 20261109: ['A'], 20261110: ['B'], 20261116: ['C'] })).toEqual({ 1: ['C'], 2: ['B'] });
  });

  it('weekdaysOf skips public holidays: the last ordinary Wednesday wins (#329)', () => {
    // 2026-12-30 and 2027-01-06 are Wednesdays; 6 January is Epiphany.
    expect(weekdaysOf({ 20261230: ['LAB'], 20270106: ['FES'] })[3]).toEqual(['LAB']);
  });

  it('weekdaysOf skips the eve of a holiday too: 21 January runs Friday-style late buses (#329)', () => {
    // 2027-01-14 and 21 are Thursdays; 22 January is a local holiday.
    expect(weekdaysOf({ 20270114: ['ORD'], 20270121: ['EVE'] })[4]).toEqual(['ORD']);
    expect(weekdaysOf({ 20270121: ['EVE'] })[4]).toEqual(['EVE']);
  });

  it('the bundled Thursday is the services of 14 January, not of the eve 21 January (#329)', () => {
    expect(calendar.weekdays[4]).toEqual(calendar.dates['20270114']);
  });

  it('weekdaysOf keeps the last holiday when every date of that weekday is one', () => {
    expect(weekdaysOf({ 20261225: ['A'], 20270101: ['B'] })[5]).toEqual(['B']);
  });

  it('no weekday of the bundled calendar equals the services of a public holiday (#329)', () => {
    const { HOLIDAYS } = createRequire(import.meta.url)('../../scripts/lib/holidays.cjs');
    const held = [...HOLIDAYS].filter((k) => calendar.dates[k]).map((k) => JSON.stringify(calendar.dates[k]));
    for (const d of Object.keys(calendar.weekdays)) expect(held).not.toContain(JSON.stringify(calendar.weekdays[d]));
  });

  it('splits quoted CSV fields with commas', () => {
    expect(splitCsvLine('1,"Xàtiva, Estació",39.4')).toEqual(['1', 'Xàtiva, Estació', '39.4']);
  });
});

describe('bus stop departures (#166)', () => {
  const calendar = { feedEnd: '20261216', dates: { 20261128: ['0'], 20261129: ['0'] } };
  // C1 runs stop 100 -> 200 -> 300; starts (delta-encoded) 600, 615, 1450 (24:10).
  const c1 = { line: 'C1', patterns: [{ h: 'Centre', s: '100 200 300', o: '0 5 9' }], starts: { 0: { 0: [600, 15, 835] } } };
  const now = new Date(2026, 10, 28, 10, 0);

  it('lists departures at a stop, skipping the terminus', () => {
    expect(departuresFor([c1], calendar, '200', '20261128').map((d) => [d.min, d.line])).toEqual([[605, 'C1'], [620, 'C1'], [1455, 'C1']]);
    expect(departuresFor([c1], calendar, '300', '20261128')).toEqual([]);
  });

  it('fills the next 2 h after the last live bus, gating by line when the destination differs', () => {
    const rows = timetableFill([c1], calendar, '200', [{ line: 'C1', destination: 'Torrefiel', seconds: 600 }], now);
    expect(rows.map((r) => r.min)).toEqual([620]); // 605 is before live 610 + 2 min
  });
});

describe('generated EMT data uses live SAE destination names', () => {
  it('L32 shows "P. Ajuntament" / "Pass.Marítim", not the GTFS headsigns', async () => {
    const { default: l32 } = await import('../data/stop-timetables/L32.json');
    expect(new Set(l32.patterns.map((p) => p.h))).toEqual(new Set(['P. Ajuntament', 'Pass.Marítim']));
  });
});

describe('EMT holidays in the bundled calendar', () => {
  // Only the dates the bundled feed holds, so a refresh past a holiday changes nothing here.
  it('25 December, 1 January and 6 January have their own services, not those of the same weekday a week before or after', () => {
    for (const key of Object.keys(calendar.dates).filter((k) => /(1225|0101|0106)$/.test(k))) {
      for (const n of [-7, 7]) {
        const d = dateOfKey(key); d.setDate(d.getDate() + n);
        const other = calendar.dates[keyOf(d)];
        if (other) expect(other, key).not.toEqual(calendar.dates[key]);
      }
    }
  });
});

describe('line 24 in the bundled feed of 2026-12-23 (#329)', () => {
  // The export lost line 24's Friday and Sunday/holiday services; the builder restores them as they were in the feed of 2026-12-10.
  const l24 = JSON.parse(fs.readFileSync('src/data/stop-timetables/L24.json', 'utf8'));
  const trips = (key) => servicesOnDay(calendar, key).reduce((n, sid) => n + Object.values(l24.starts[sid] ?? {}).reduce((a, v) => a + v.length, 0), 0);

  it.each(['20261225', '20270106', '20270108', '20270110'])('runs on %s', (key) => expect(trips(key)).toBeGreaterThan(0));
  it.each(['20270129', '20270131'])('runs on %s, a Friday or Sunday after feedEnd, through the weekday pattern', (key) => {
    expect(key > calendar.feedEnd).toBe(true);
    expect(trips(key)).toBeGreaterThan(0);
  });
  // 26:30 and 24:44 in the raw feed of 2026-12-10: Friday nights have a later last bus than Sundays and holidays.
  it.each([['20261225', 1590], ['20261227', 1484], ['20270101', 1484], ['20270106', 1484], ['20270108', 1590]])('last bus at stop 2173 on %s', (key, min) => {
    expect(departuresFor([l24], calendar, '2173', key).at(-1).min).toBe(min);
  });
});
