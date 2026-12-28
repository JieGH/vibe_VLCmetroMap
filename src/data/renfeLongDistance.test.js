import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import file from './renfe/avld.json';
import boards from '../services/fixtures/adif/long_distance_2026-12-26.json';
import feed from '../services/fixtures/adif/avld_feed_2026-12-26.json';
import { trainNumber } from '../utils/renfeTrainNumber.js';

const { longDistanceDay, toServiceDay, runsAsCercanias, toMinutes, callsOfTrip, longDistanceRows, nameOf } = createRequire(import.meta.url)('../../scripts/build_renfe_timetables.cjs');
const lines = Object.values(import.meta.glob('./renfe/LC*.json', { eager: true, import: 'default' }));

// The raw AV/LD and Cercanías rows of Service Day 2026-12-26, run through the build. They stay when the shipped file is refetched.
const calls = feed.trips.flatMap(([id, route, stops]) => callsOfTrip(id, trainNumber(id), route, stops.map(([stop, arr, dep]) => ({ id: stop, arr: toMinutes(arr), min: toMinutes(dep) }))));
const built = Object.fromEntries(Object.keys(boards).map((station) => [station,
  longDistanceRows(calls.filter((c) => c.station === station).map((c) => c.call), station, feed.cercanias.filter((t) => t.stops.includes(station)))
    .map((r) => ({ ...r, from: nameOf(r.from, (id) => ({ stop_name: feed.names[id] })), to: nameOf(r.to, (id) => ({ stop_name: feed.names[id] })) }))]));
const cercaniasNumbers = new Set(feed.cercanias.flatMap((t) => t.number.split('|')));

const rowOf = (station, number) => built[station].filter((r) => r.number.split('|').includes(number));
const clock = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));

describe('long-distance trains against the Adif boards of 2026-12-26 (#463)', () => {
  it.each(Object.keys(boards))('has every Renfe long-distance train of %s once, with the same times and names, or as a Cercanías row', (station) => {
    const { trains, stations } = boards[station];
    const name = (list) => stations[list.code];
    for (const t of trains) {
      const numbers = t.commercial_id.flatMap((c) => c.numbers);
      const rows = [...new Set(numbers.flatMap((n) => rowOf(station, n)))];
      // 14419 is C2 24061 on the screens: no number is shared, the test below covers it.
      if (!rows.length) { expect(numbers.includes('14419') || numbers.some((n) => cercaniasNumbers.has(n)), numbers.join()).toBe(true); continue; }
      expect(rows.length, numbers.join()).toBe(1);
      const [row] = rows;
      expect(row.arr, numbers.join()).toBe(t.class_stop === 'origin' ? undefined : clock(t.arrival_time));
      expect(row.dep, numbers.join()).toBe(t.class_stop === 'destination' ? undefined : clock(t.departure_time));
      expect(row.from, numbers.join()).toBe(t.class_stop === 'origin' ? undefined : name(t.origins[0]));
      expect(row.to, numbers.join()).toBe(t.class_stop === 'destination' ? undefined : name(t.destinations.at(-1)));
    }
  });

  it('names the terminus Adif shows when the feed splits a train into parts', () => {
    const one = (station, number) => rowOf(station, number)[0];
    expect(one('65000', '01101').from).toBe('Figueres-Vilafant');
    expect(one('65000', '01463').to).toBe('Cartagena');
    expect(one('65000', '01460').from).toBe('Cartagena');
    expect(one('65000', '18511').from).toBe('Zaragoza Delicias');
    expect(one('65000', '18506').to).toBe('Zaragoza Delicias');
    expect(one('65000', '35623').to).toBe('Cartagena');
    expect(one('03216', '05951')).toMatchObject({ from: 'Castelló de la Plana', to: 'Madrid Puerta de Atocha-Almudena Grandes' });
  });

  it('lists a train sold under two numbers once: the Avant number goes with the AVE', () => {
    for (const [ave, avant] of [['05951', '34951'], ['05140', '34140'], ['05181', '34181'], ['05210', '34210']]) {
      expect(built['03216'].filter((r) => r.number.includes(avant))).toEqual(rowOf('03216', ave));
      expect(rowOf('03216', ave)[0].product).toBe('AVE');
    }
  });

  it('leaves the Alcoi trains to their C2 row, which Adif lists under both numbers (14415 = 24037)', () => {
    const numbers = built['65000'].flatMap((r) => r.number.split('|'));
    for (const n of ['14411', '14413', '14415', '14417', '14419', '14421']) expect(numbers).not.toContain(n);
  });

  it('keeps 03981, which Renfe times at Sorolla though the Adif board did not list it', () => {
    expect(rowOf('03216', '03981')).toMatchObject([{ from: 'Sevilla-Santa Justa', arr: 20 * 60 + 54 }]);
    expect(boards['03216'].trains.some((t) => t.commercial_id[0].numbers.includes('03981'))).toBe(false);
  });
});

describe('the shipped long-distance file, whichever feed copy built it (#463)', () => {
  const date = (key) => Date.UTC(+key.slice(0, 4), key.slice(4, 6) - 1, +key.slice(6));
  const length = (date(file.lastDay) - date(file.first)) / 86_400_000 + 1;

  it('has one day mark per day from first to lastDay, its last day in use', () => {
    const rows = Object.values(file.stations).flat();
    expect(rows.every((r) => r.days.length === length)).toBe(true);
    expect(rows.some((r) => r.days.at(-1) === '1')).toBe(true);
  });

  it('lists a train once per station and day', () => {
    for (const rows of Object.values(file.stations)) {
      for (let day = 0; day < length; day++) {
        const numbers = rows.filter((r) => r.days[day] === '1').flatMap((r) => r.number.split('|'));
        expect(numbers).toEqual([...new Set(numbers)]);
      }
    }
  });

  it('gives no arrival to a train that starts here and no departure to one that ends here', () => {
    for (const r of Object.values(file.stations).flat()) {
      expect([r.arr === undefined, r.dep === undefined], r.number).toEqual([r.from === undefined, r.to === undefined]);
      expect(r.from ?? r.to, r.number).toBeDefined();
    }
  });
});

describe('long-distance build helpers (#463)', () => {
  const part = (number, digit, ids, at, arr, dep) => ({ number, part: digit, product: 'AVE', ids, at, arr, dep });

  it('counts a time before 04:00 as the day before, and one past 28:00 as the day after', () => {
    expect(toServiceDay(30, 35)).toEqual({ shift: -1, arr: 1470, dep: 1475 });
    expect(toServiceDay(undefined, 1500)).toEqual({ shift: 0, dep: 1500, arr: undefined });
    expect(toServiceDay(1690, 1690)).toEqual({ shift: 1, arr: 250, dep: 250 });
  });

  it('gives no arrival to a train that starts here and no departure to one that ends here', () => {
    const [start, end] = longDistanceDay([part('1', '1', ['H', 'B'], 0, 600, 600), part('2', '1', ['A', 'H'], 1, 700, 700)]);
    expect(start).toEqual({ number: '1', product: 'AVE', to: 'B', dep: 600 });
    expect(end).toEqual({ number: '2', product: 'AVE', from: 'A', arr: 700 });
  });

  it('keeps apart two trains at one time on different routes', () => {
    expect(longDistanceDay([part('1', '1', ['A', 'H'], 1, 700, 700), part('2', '1', ['B', 'H'], 1, 700, 700)])).toHaveLength(2);
  });
});

describe('a number shared with a Cercanías train (#463)', () => {
  const call = (at, arr) => ({ number: '35414', part: '1', product: 'REG', ids: ['A', 'H'], times: [{ min: 0, arr: 0 }, { min: arr, arr }], at, arr });
  const trip = (start) => ({ number: '35414|14462', stops: ['H', 'B'], start, offsets: [0, 9], arrivals: [0, 9] });

  it('hides the long-distance row only when the times agree too', () => {
    expect(longDistanceRows([call(1, 971)], 'H', [trip(555)])).toHaveLength(1);
    expect(longDistanceRows([call(1, 971)], 'H', [trip(960)])).toEqual([]);
  });
});

describe('runsAsCercanias (#463)', () => {
  const call = { ids: ['H', 'B', 'C', 'D'], at: 0, times: [{ min: 600, arr: 600 }, { min: 608, arr: 608 }, { min: 611, arr: 611 }, { min: 700, arr: 700 }] };
  const trip = (stops, offsets) => ({ stops, start: 600, offsets, arrivals: offsets });

  it('is the same train when it leaves at the same minute and calls at the same next two stops', () => {
    expect(runsAsCercanias(call, trip(['H', 'B', 'C', 'X'], [0, 8, 11, 59]))).toBe(true);
    expect(runsAsCercanias(call, trip(['H', 'B', 'X'], [0, 8, 11]))).toBe(false);
    expect(runsAsCercanias(call, trip(['H', 'B', 'C'], [5, 8, 11]))).toBe(false);
  });
});

describe('Cercanías arrival times (#463)', () => {
  it('adds a second list only where an arrival differs, never after the departure', () => {
    const patterns = lines.flatMap((l) => l.patterns);
    const withArrivals = patterns.filter((p) => p.a);
    expect(withArrivals.length).toBeGreaterThan(0);
    for (const p of withArrivals) {
      const o = p.o.split(' ').map(Number); const a = p.a.split(' ').map(Number);
      expect(a).toHaveLength(o.length);
      expect(p.a).not.toBe(p.o);
      expect(a.every((v, i) => v <= o[i] && (!i || v >= o[i - 1]))).toBe(true);
    }
  });
});
