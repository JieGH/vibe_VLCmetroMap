import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import sample4083 from '../../docs/research/metrobus-samples/times-stop-4083-20261215.json';

const { parseTimes, chainLine, groupDays, buildLineFile } = createRequire(import.meta.url)('../../scripts/build_metrobus_timetables.cjs');

const rows = (...mins) => mins.map((m) => (Array.isArray(m) ? { min: m[0], headsign: 'X', last: true } : { min: m, headsign: 'X', last: false }));

describe('chainLine (#204)', () => {
  it('chains each first-stop departure to the next matching departure at every later stop', () => {
    const byStop = new Map([['A', rows(600, 620)], ['B', rows(605, 625)], ['C', rows([610], [630])]]);
    const { trips, dropped } = chainLine(['A', 'B', 'C'], byStop);
    expect(trips).toEqual([
      { start: 600, headsign: 'X', stops: ['A', 'B', 'C'], offsets: [0, 5, 10] },
      { start: 620, headsign: 'X', stops: ['A', 'B', 'C'], offsets: [0, 5, 10] },
    ]);
    expect(dropped).toBe(0);
  });

  it('starts a short-turn trip at a middle stop and ends a partial one early', () => {
    const byStop = new Map([['A', rows(600)], ['B', rows(605, 640)], ['C', rows([610], 645)], ['D', rows([650])]]);
    const { trips } = chainLine(['A', 'B', 'C', 'D'], byStop);
    expect(trips.map((t) => [t.start, t.stops.join('')])).toEqual([[600, 'ABC'], [640, 'BCD']]);
  });

  it('drops a row that cannot chain to any other stop and counts it', () => {
    const byStop = new Map([['A', rows(600)], ['B', rows(700)], ['C', rows(900)]]);
    const { trips, dropped } = chainLine(['A', 'B', 'C'], byStop);
    expect(trips).toEqual([]);
    expect(dropped).toBe(3);
  });
});

describe('parseTimes (#204)', () => {
  it('reads hour-map rows into minutes of the Service Day, keeping terminus rows flagged', () => {
    const out = parseTimes(sample4083);
    expect(out).toHaveLength(454);
    expect(out.filter((r) => r.last)).toHaveLength(168);
    const r = out.find((x) => x.line === '161C' && x.dir === 1);
    expect(r).toMatchObject({ headsign: 'Xirivella' });
    expect(parseTimes({ 29: [{ minute: '05', route_short_name: '1', direction_id: 0, stop_headsign: 'V', isLastStop: false }] })[0].min).toBe(29 * 60 + 5);
    expect(parseTimes([])).toEqual([]);
  });
});

describe('groupDays and buildLineFile (#204)', () => {
  it('days with the same sample signature share one service, the first day is its representative', () => {
    const g = groupDays([{ key: '1', sig: 'a' }, { key: '2', sig: 'b' }, { key: '3', sig: 'a' }]);
    expect(g).toEqual([{ id: '0', rep: '1', keys: ['1', '3'] }, { id: '1', rep: '2', keys: ['2'] }]);
  });

  it('shares patterns across services and delta-codes the starts', () => {
    const trip = (start) => ({ start, headsign: 'V', stops: ['A', 'B'], offsets: [0, 4] });
    const file = buildLineFile('161', { 0: [trip(660), trip(600), trip(630)], 1: [trip(700)] });
    expect(file).toEqual({ line: '161', patterns: [{ h: 'V', s: 'A B', o: '0 4' }], starts: { 0: { 0: [600, 30, 30] }, 1: { 0: [700] } } });
  });
});
