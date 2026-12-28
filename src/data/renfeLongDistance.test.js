import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import file from './renfe/avld.json';
import boards from '../services/fixtures/adif/long_distance_2026-12-26.json';

const { longDistanceDay, toServiceDay, runsAsCercanias } = createRequire(import.meta.url)('../../scripts/build_renfe_timetables.cjs');
const lines = Object.values(import.meta.glob('./renfe/LC*.json', { eager: true, import: 'default' }));
const cercaniasNumbers = new Set(lines.flatMap((l) => Object.values(l.numbers).flatMap((byIdx) => Object.values(byIdx).flat())).flatMap((n) => n.split('|')));

const DAY = (Date.UTC(2026, 11, 26) - Date.UTC(+file.first.slice(0, 4), file.first.slice(4, 6) - 1, +file.first.slice(6))) / 86_400_000;
const on = (station) => file.stations[station].filter((r) => r.days[DAY] === '1');
const rowOf = (station, number) => on(station).filter((r) => r.number.split('|').includes(number));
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
      expect(on('03216').filter((r) => r.number.includes(avant))).toEqual(rowOf('03216', ave));
      expect(rowOf('03216', ave)[0].product).toBe('AVE');
    }
  });

  it('leaves the Alcoi trains to their C2 row, which Adif lists under both numbers (14415 = 24037)', () => {
    const numbers = file.stations['65000'].flatMap((r) => r.number.split('|'));
    for (const n of ['14411', '14413', '14415', '14417', '14419', '14421']) expect(numbers).not.toContain(n);
  });

  it('keeps 03981, which Renfe times at Sorolla though the Adif board did not list it', () => {
    expect(rowOf('03216', '03981')).toMatchObject([{ from: 'Sevilla-Santa Justa', arr: 20 * 60 + 54 }]);
    expect(boards['03216'].trains.some((t) => t.commercial_id[0].numbers.includes('03981'))).toBe(false);
  });

  it('ends on the feed\'s last long-distance day: no row runs past it', () => {
    expect(file.lastDay).toBe('20270124');
    const length = (Date.UTC(2027, 0, 24) - Date.UTC(2026, 11, 17)) / 86_400_000 + 1;
    const rows = Object.values(file.stations).flat();
    expect(rows.every((r) => r.days.length === length)).toBe(true);
    expect(rows.some((r) => r.days.at(-1) === '1')).toBe(true);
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
