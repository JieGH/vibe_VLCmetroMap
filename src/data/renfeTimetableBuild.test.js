import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import stations from './renfe/stations.json';
import shapes from './renfe/shapes.json';
import calendar from './renfe/calendar.json';

const { corridorFor, parseCsvLine, toMinutes, dedupeTrips } = createRequire(import.meta.url)('../../scripts/build_renfe_timetables.cjs');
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
  it('has about 80 stations with unique renfe: ids', () => {
    expect(stations.length).toBeGreaterThan(60);
    expect(stations.length).toBeLessThan(110);
    expect(new Set(stations.map((s) => s.id)).size).toBe(stations.length);
    expect(stations.every((s) => /^renfe:\d+$/.test(s.id))).toBe(true);
  });
  it('has Nord and Joaquín Sorolla as all-trains stations; Sorolla has no lines (#268)', () => {
    const allTrains = stations.filter((s) => s.allTrains).map((s) => s.id).sort();
    expect(allTrains).toEqual(['renfe:03216', 'renfe:65000']);
    expect(stations.find((s) => s.id === 'renfe:03216')).toMatchObject({ lat: 39.460045, lon: -0.381206, lines: [] }); // the basemap's own station point (#281), not Renfe's 180 m away
    expect(stations.find((s) => s.id === 'renfe:65000').lines.length).toBeGreaterThan(0);
  });
  it('resolves every timetable stop to a station', () => {
    const ids = new Set(stations.map((s) => s.id));
    for (const l of lines) for (const p of l.patterns) for (const s of p.s.split(' ')) expect(ids.has(`renfe:${s}`)).toBe(true);
  });
  it('keeps one train number per departure, parallel to starts', () => {
    for (const l of lines) for (const [svc, byPattern] of Object.entries(l.starts)) for (const [idx, list] of Object.entries(byPattern)) {
      expect(l.numbers[svc][idx]).toHaveLength(list.length);
      // A Regional trip no Cercanias trip twins has "R" numbers: it keeps its stops on the map but no board lists it.
      expect(l.numbers[svc][idx].every((n) => /^(R\d{5}(\|R\d{5})*|\d{5}(\|\d{5})*)$/.test(n))).toBe(true);
    }
  });
  it('merges a Regional trip into its Cercanias twin despite another headsign, and keeps both numbers', () => {
    const base = { line: 'C6', stops: ['a', 'b', 'c'], offsets: [0, 10, 20], start: 1215 };
    const [kept, ...rest] = dedupeTrips([
      { ...base, service: 'r:1', headsign: 'Tortosa', number: '14016' },
      { ...base, service: 'c:1', headsign: 'Vinaros', number: '30716' },
    ]);
    expect(rest).toEqual([]);
    expect(kept).toMatchObject({ headsign: 'Vinaros', number: '30716|14016' });
  });
  it('still keeps two Cercanias trips of different headsigns apart', () => {
    const base = { line: 'C6', stops: ['a', 'b', 'c'], offsets: [0, 10, 20], start: 1215, service: 'c:1' };
    expect(dedupeTrips([{ ...base, headsign: 'X', number: '1' }, { ...base, headsign: 'Y', number: '2' }]).length).toBe(2);
  });
  it('keeps regional-only stops (Teruel, with no Cercanias line) and only calendar services that exist', () => {
    expect(stations.find((s) => s.id === 'renfe:67200')?.lines).toEqual([]);
    const all = new Set(lines.flatMap((l) => Object.keys(l.starts)));
    for (const svc of Object.values(calendar.dates).flat()) expect(all.has(svc)).toBe(true);
  });
});
