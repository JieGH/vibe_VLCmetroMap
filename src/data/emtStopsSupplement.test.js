import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import REAL_EMT_STOPS from './emt_stops.json';

const { supplementStops } = createRequire(import.meta.url)('../../scripts/fetch_emt_stops.cjs');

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
