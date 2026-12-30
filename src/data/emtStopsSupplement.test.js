import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import REAL_EMT_STOPS from './emt_stops.json';
import MB_STOPS from './metrobus/stops.json';
import METRO from './gtfs_expanded.json';
import { getRealBusLines } from './emtData';

const { supplementStops, stopLines, applyLines, coversWeek } = createRequire(import.meta.url)('../../scripts/fetch_emt_stops.cjs');

describe('EMT stop supplement (#251)', () => {
  const have = { stopCode: '1', stopName: 'Layer 226 name', coordinates: [-0.1, 39.1], lines: ['9'], qrUrl: 'x' };
  const gtfs = {
    1: { name: 'GTFS name', lat: 1, lon: 2 },
    2: { name: 'New stop', lat: 39.4630654551484, lon: -0.348864186289426 },
  };

  it('adds a stop missing from layer 226 with GTFS coordinates and its lines, and leaves existing ones', () => {
    const { stops, added } = supplementStops([have], { 1: ['9'], 2: ['35', '59'] }, gtfs);
    expect(stops[0]).toBe(have);
    expect(added).toEqual([{
      stopCode: '2',
      stopName: 'New stop',
      coordinates: [-0.348864, 39.463065],
      lines: ['35', '59'],
      qrUrl: 'http://www.emtvalencia.es/QR.php?sec=est&p=2',
    }]);
    expect(stops).toHaveLength(2);
  });

  it('every stop in the stop-timetable patterns is in emt_stops.json', () => {
    const dir = path.resolve(__dirname, 'stop-timetables');
    const known = new Set(REAL_EMT_STOPS.map((s) => s.stopCode));
    const missing = new Set();
    for (const f of fs.readdirSync(dir).filter((n) => /^L.+\.json$/.test(n))) {
      for (const p of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).patterns) {
        for (const code of p.s.split(' ')) if (!known.has(code)) missing.add(code);
      }
    }
    expect([...missing]).toEqual([]);
  });
});

describe('the lines of an EMT stop follow the timetable', () => {
  const dates = { 20261217: ['0'], 20261230: ['1'], 20261231: ['1'] };
  const tt = (line, service, stops) => ({ line, patterns: [{ s: stops }], starts: { [service]: { 0: [600] } } });

  it('takes every stop of a pattern that runs on the day or later, not one that only ran before', () => {
    expect(stopLines([tt('C2', '1', '1 2'), tt('7', '0', '1')], dates, '20261230')).toEqual({ 1: ['C2'], 2: ['C2'] });
    expect(stopLines([tt('7', '0', '1')], dates, '20261217')).toEqual({ 1: ['7'] });
  });

  it('covers a week only with a Service Day seven days ahead or later, over a month end too', () => {
    expect(coversWeek(dates, '20261224')).toBe(true);
    expect(coversWeek(dates, '20261225')).toBe(false);
    expect(coversWeek({ 20270103: ['0'] }, '20261227')).toBe(true);
  });

  it('replaces the city lines, and renames the sublines of a stop without a timetable line', () => {
    const city = [
      { stopCode: '1', lines: ['79', '80', '4'] },
      { stopCode: '2', lines: ['90', '89', '9'] },
      { stopCode: '3', lines: ['9', '4'] },
    ];
    const out = applyLines(city, { 1: ['4', '10', 'C2'], 3: ['4', '9'] });
    expect(out.map((s) => s.lines)).toEqual([['4', '10', 'C2'], ['9', 'C3'], ['9', '4']]); // same lines: the city's order stays
  });
});

describe('the committed EMT stop lines', () => {
  const dir = path.resolve(__dirname, 'stop-timetables');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const { dates } = read('calendar.json');
  const lastDayOfService = {};
  for (const [day, services] of Object.entries(dates)) for (const s of services) if (!(lastDayOfService[s] > day)) lastDayOfService[s] = day;
  const last = {}; // stopCode -> { line: the last day it calls there }
  for (const f of fs.readdirSync(dir).filter((n) => /^L.+\.json$/.test(n))) {
    const { line, patterns, starts } = read(f);
    for (const [service, byPattern] of Object.entries(starts)) for (const idx of Object.keys(byPattern)) {
      for (const code of patterns[idx].s.split(' ')) {
        const l = (last[code] ||= {});
        if (!(l[line] > lastDayOfService[service])) l[line] = lastDayOfService[service];
      }
    }
  }
  // The day of the build is not stored, so find it: a day from which every stop that still has a line lists exactly those lines.
  // A stop without one keeps the city's lines; there are only a few of them.
  const problems = (day) => REAL_EMT_STOPS.flatMap(({ stopCode, lines }) => {
    const current = Object.entries(last[stopCode] ?? {}).filter(([, d]) => d >= day).map(([l]) => l);
    if (!current.length) return [`${stopCode}: no line from ${day}`];
    return current.length === lines.length && current.every((l) => lines.includes(l)) ? [] : [`${stopCode}: lists ${lines}, the timetable has ${current}`];
  });

  it('lists at every stop the lines that call there from the day of the build, and no other', () => {
    const days = [...new Set(Object.values(lastDayOfService))].sort();
    const found = days.map((day) => problems(day)).map((all) => ({ wrong: all.filter((p) => !p.includes(': no line')), without: all.filter((p) => p.includes(': no line')) }));
    const best = found.reduce((a, b) => (b.wrong.length + b.without.length < a.wrong.length + a.without.length ? b : a));
    expect(best.wrong).toEqual([]);
    expect(best.without.length, best.without.join('; ')).toBeLessThan(REAL_EMT_STOPS.length / 100);
  });

  it('offers C2 and C3 in line search, not the city sublines', () => {
    const ids = getRealBusLines().map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(['C2', 'C3']));
    expect(ids.filter((id) => ['79', '80', '89', '90'].includes(id))).toEqual([]);
  });
});

describe('MetroBus and Metro stop lines have a timetable there, and the other way round', () => {
  const mismatches = (folder, stops) => {
    const by = {};
    const dir = path.resolve(__dirname, folder);
    for (const f of fs.readdirSync(dir).filter((n) => /^L.+\.json$/.test(n))) {
      const { line, patterns } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const p of patterns) for (const code of p.s.split(' ')) (by[code] ||= new Set()).add(line);
    }
    return stops.flatMap(([code, lines]) => [
      ...lines.filter((l) => !by[code]?.has(l)).map((l) => `${code}:${l} without a timetable`),
      ...[...(by[code] ?? [])].filter((l) => !lines.includes(l)).map((l) => `${code}:${l} not listed`),
    ]);
  };

  it('MetroBus', () => {
    const known = '3088:433B without a timetable'; // allowed, not required: a data refresh may close it
    expect(mismatches('metrobus-timetables', MB_STOPS.map((s) => [s.stopCode, s.lines])).filter((m) => m !== known)).toEqual([]);
  });

  it('Metro', () => {
    const stations = METRO.features.filter((f) => f.geometry.type === 'Point').map((f) => [String(f.properties.stop_id), f.properties.lines.map(String)]);
    const known = '100:4 without a timetable'; // Fira València, ADR-0003; allowed, not required
    expect(mismatches('station-timetables', stations).filter((m) => m !== known)).toEqual([]);
  });
});

describe('fetch_emt_stops with stop timetables that end too soon', () => {
  it('exits 1 and leaves emt_stops.json unchanged', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emt-stops-')); // a copy of the scripts, so the real data is never at risk
    const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    for (const f of ['scripts/fetch_emt_stops.cjs', 'scripts/build_stop_timetables.cjs', 'scripts/lib/holidays.cjs']) put(f, fs.readFileSync(f, 'utf8'));
    put('src/data/stop-timetables/calendar.json', JSON.stringify({ dates: { 20200101: [] } }));
    put('src/data/emt_stops.json', 'untouched');
    const run = spawnSync(process.execPath, [path.join(root, 'scripts/fetch_emt_stops.cjs'), '--supplement-only'], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('less than a week from today');
    expect(fs.readFileSync(path.join(root, 'src/data/emt_stops.json'), 'utf8')).toBe('untouched');
    fs.rmSync(root, { recursive: true, force: true });
  });
});
