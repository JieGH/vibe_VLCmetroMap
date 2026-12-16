import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import sample4083 from '../../docs/research/metrobus-samples/times-stop-4083-20261215.json';
import sample760 from '../../docs/research/metrobus-samples/times-stop-760-20261214.json';
import require112A from './metrobus-timetables/L112A.json';
import { sameTerminus } from '../services/journeyPlanner/terminusName';
import { bundledMetrobusDepartures } from '../services/metrobusArrivalService';

const { parseTimes, chainLine, groupDays, buildLineFile, pickSample } = createRequire(import.meta.url)('../../scripts/build_metrobus_timetables.cjs');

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

describe('live destination names (#211)', () => {
  const row = (line, stop_headsign) => ({ 9: [{ minute: '00', route_short_name: line, direction_id: 0, stop_headsign, isLastStop: false }] });
  it('parseTimes maps a timetable headsign to the live name of its line only', () => {
    expect(parseTimes(row('112A', 'València (Ricardo Micó)'))[0].headsign).toBe('València');
    expect(parseTimes(row('161', 'València (Ricardo Micó)'))[0].headsign).toBe('València (Ricardo Micó)');
  });
  it('a live "València" is the same terminus as every bundled 112A headsign that names València', () => {
    const heads = require112A.patterns.map((p) => p.h).filter((h) => h.startsWith('València'));
    expect(heads).toContain('València');
    expect(heads.every((h) => sameTerminus('València', h, '112A'))).toBe(true);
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

describe('pattern keys and day sample (#204)', () => {
  it('many trips with jittery offsets on one stop sequence make one pattern with median offsets', () => {
    const trips = [[0, 4, 9], [0, 5, 10], [0, 5, 11], [0, 6, 10], [0, 4, 12]].map((offsets, i) => ({ start: 600 + i * 10, headsign: 'V', stops: ['A', 'B', 'C'], offsets }));
    const file = buildLineFile('161', { 0: trips });
    expect(file.patterns).toEqual([{ h: 'V', s: 'A B C', o: '0 5 10' }]);
    expect(file.starts[0][0]).toEqual([600, 10, 10, 10, 10]);
  });

  it('a different headsign or stop sequence is a different pattern, and medians never decrease', () => {
    const t = (headsign, stops, offsets) => ({ start: 600, headsign, stops, offsets });
    const file = buildLineFile('X', { 0: [t('V', ['A', 'B'], [0, 3]), t('Q', ['A', 'B'], [0, 3]), t('V', ['A', 'C'], [0, 3]), t('V', ['A', 'B'], [0, 3])] });
    expect(file.patterns.map((p) => `${p.h}:${p.s}`)).toEqual(['V:A B', 'Q:A B', 'V:A C']);
    const jitter = buildLineFile('X', { 0: [t('V', ['A', 'B', 'C'], [0, 8, 8]), t('V', ['A', 'B', 'C'], [0, 2, 5]), t('V', ['A', 'B', 'C'], [0, 8, 5])] });
    expect(jitter.patterns[0].o).toBe('0 8 8');
  });

  it('samples one stop per line, once each', () => {
    const first = { a: '1', b: '1', c: '2', d: undefined };
    expect(pickSample([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], (l) => first[l.id])).toEqual(['1', '2']);
  });
});

describe('end to end from saved API answers (#204)', () => {
  const line = (data) => {
    const rows = (code, d) => parseTimes(d).filter((r) => r.line === '161' && r.dir === 0);
    const byStop = new Map([['760', rows('760', sample760)], ['4083', rows('4083', data)]]);
    const { trips } = chainLine(['760', '4083'], byStop);
    return buildLineFile('161', { 0: trips });
  };

  it('parse, chain and build give the line file shape the app reads', () => {
    const file = line(sample4083);
    expect(file.line).toBe('161');
    expect(file.patterns.length).toBeGreaterThan(0);
    for (const p of file.patterns) {
      expect(p.s).toBe('760 4083');
      expect(p.o.split(' ')).toHaveLength(2);
    }
    const calendar = { feedEnd: '20261221', dates: { 20261215: ['0'] }, weekdays: { 2: ['0'] } };
    const deps = bundledMetrobusDepartures({ calendar, lines: [file] }, '760', new Date(2026, 11, 15, 12, 0));
    expect(deps.length).toBeGreaterThan(0);
    expect(deps.every((d) => d.line === '161')).toBe(true);
  });

  it('a successful but empty answer (no service today) gives a line file with no trips', () => {
    expect(parseTimes({})).toEqual([]);
    const file = buildLineFile('161', { 0: chainLine(['760', '4083'], new Map()).trips });
    expect(file).toEqual({ line: '161', patterns: [], starts: {} });
  });
});
