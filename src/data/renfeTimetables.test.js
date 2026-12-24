import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import calendar from './renfe/calendar.json';
import { keyOf, dateOfKey } from '../utils/dayKey';

// #216: a physical train must not be listed twice on a line (a Cercanias and a Regional trip, or an exact copy).
const dir = new URL('./renfe/', import.meta.url);
const files = fs.readdirSync(dir).filter((f) => /^LC\d+\.json$/.test(f));

describe('bundled Renfe timetables', () => {
  it.each(files)('%s lists no train twice in one service', (file) => {
    const { patterns, starts } = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));
    const dupes = [];
    for (const [service, byPattern] of Object.entries(starts)) {
      const trips = [];
      for (const [idx, deltas] of Object.entries(byPattern)) {
        const p = patterns[idx];
        const stops = p.s.split(' '); const offs = p.o.split(' ').map(Number);
        let t = 0;
        for (const d of deltas) { t += d; trips.push({ h: p.h, start: t, times: new Map(stops.map((id, i) => [id, t + offs[i]])) }); }
      }
      const exact = new Set();
      trips.forEach((a, i) => {
        const key = `${a.h}|${a.start}|${[...a.times.keys()].join(' ')}`;
        if (exact.has(key)) dupes.push(`${service} exact ${key}`);
        exact.add(key);
        // The same headsign with 2 or more shared stops, first at the same minute, last within 2 and the rest within 5, is one train (as the build's dedupeTrips).
        for (const b of trips.slice(i + 1)) {
          if (a.h !== b.h) continue; // different headsign at one minute is legitimate: a Regional twin is merged by the build and a leftover is "R"-tagged (off boards); #223 found only R-vs-R pairs, one train number split into two GTFS trips
          const shared = [...a.times].filter(([id]) => b.times.has(id));
          const gap = ([id, m]) => Math.abs(m - b.times.get(id));
          if (shared.length >= 2 && gap(shared[0]) <= 1 && gap(shared.at(-1)) <= 2 && shared.every((x) => gap(x) <= 5)) dupes.push(`${service} ${a.h} ${a.start}/${b.start}`);
        }
      });
    }
    expect(dupes).toEqual([]);
  });
});

describe('bundled Renfe calendar and public holidays', () => {
  it.each(['20261225', '20270101', '20270106'])('%s has its own service, not that of the same weekday a week before or after', (key) => {
    expect(key <= calendar.feedEnd).toBe(true);
    expect(calendar.dates[key]).toBeDefined();
    for (const other of [-7, 7].map((n) => { const d = dateOfKey(key); d.setDate(d.getDate() + n); return keyOf(d); })) if (calendar.dates[other]) expect(calendar.dates[other]).not.toEqual(calendar.dates[key]);
  });

  // 25 December and 1 January 2026-27 (Friday), 6 January (Wednesday): the services of those dates, not of an ordinary Friday or Wednesday.
  it('no weekdays entry holds the services of a public holiday', () => {
    const held = ['20261225', '20270101', '20270106'].map((k) => JSON.stringify(calendar.dates[k]));
    for (const d of Object.keys(calendar.weekdays)) expect(held).not.toContain(JSON.stringify(calendar.weekdays[d]));
  });
});
