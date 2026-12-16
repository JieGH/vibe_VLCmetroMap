import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import stations from './renfe/stations.json';
import shapes from './renfe/shapes.json';
import calendar from './renfe/calendar.json';

const { corridorFor, parseCsvLine, toMinutes } = createRequire(import.meta.url)('../../scripts/build_renfe_timetables.cjs');
const lines = Object.values(import.meta.glob('./renfe/L*.json', { eager: true, import: 'default' }));

describe('build_renfe_timetables helpers (#213)', () => {
  it('reads quoted CSV fields and trims the padding', () => {
    expect(parseCsvLine('a  ,"b, c",  d ')).toEqual(['a', 'b, c', 'd']);
  });
  it('reads GTFS times past midnight into minutes', () => {
    expect(toMinutes('8:30:00')).toBe(510);
    expect(toMinutes('25:05:00')).toBe(1505);
  });
  it('maps a regional trip to the line sharing most of its stops, a tie to the smaller line', () => {
    const sets = { C1: new Set(['a', 'b', 'c', 'd']), C2: new Set(['a', 'b', 'x']) };
    expect(corridorFor(['a', 'b', 'c'], sets)).toBe('C1');
    expect(corridorFor(['a', 'b'], sets)).toBe('C2');
    expect(corridorFor(['z', 'y'], sets)).toBe(null);
  });
});

describe('Renfe data (#213)', () => {
  it('has the five Cercanias Valencia lines and ten shapes', () => {
    expect(lines.map((l) => l.line).sort()).toEqual(['C1', 'C2', 'C3', 'C5', 'C6']);
    expect(Object.keys(shapes)).toHaveLength(10);
  });
  it('has about 80 stations with unique renfe: ids, each on a line', () => {
    expect(stations.length).toBeGreaterThan(60);
    expect(stations.length).toBeLessThan(110);
    expect(new Set(stations.map((s) => s.id)).size).toBe(stations.length);
    expect(stations.every((s) => /^renfe:\d+$/.test(s.id) && s.lines.length)).toBe(true);
  });
  it('resolves every timetable stop to a station', () => {
    const ids = new Set(stations.map((s) => s.id));
    for (const l of lines) for (const p of l.patterns) for (const s of p.s.split(' ')) expect(ids.has(`renfe:${s}`)).toBe(true);
  });
  it('keeps one train number per departure, parallel to starts', () => {
    for (const l of lines) for (const [svc, byPattern] of Object.entries(l.starts)) for (const [idx, list] of Object.entries(byPattern)) {
      expect(l.numbers[svc][idx]).toHaveLength(list.length);
      expect(l.numbers[svc][idx].every((n) => /^\d{5}(\|\d{5})*$/.test(n))).toBe(true);
    }
  });
  it('keeps regional-only stops (Teruel, C5 corridor) and only calendar services that exist', () => {
    expect(stations.find((s) => s.id === 'renfe:67200')?.lines).toEqual(['C5']);
    const all = new Set(lines.flatMap((l) => Object.keys(l.starts)));
    for (const svc of Object.values(calendar.dates).flat()) expect(all.has(svc)).toBe(true);
  });
});
