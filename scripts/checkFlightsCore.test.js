import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { inspectBoard, summarize } from './checkFlightsCore.mjs';

const rows = JSON.parse(fs.readFileSync(new URL('../netlify/tests/fixtures/aena-vlc-departures.json', import.meta.url), 'utf8')); // real rows of Aena's feed
const NOW = Date.UTC(2026, 11, 23, 12, 57);

describe('inspectBoard', () => {
  it('counts rows, flights, unreadable rows, unknown status codes and airports', () => {
    const bad = [{ ...rows[0], numVuelo: '' }, { ...rows[1], estado: 'ZZZ' }];
    const s = inspectBoard([...rows, ...bad], 'S', NOW);
    expect(s.rows).toBe(rows.length + 2);
    expect(s.unreadable).toBe(1);
    expect(s.unknownStatus).toEqual(['ZZZ']);
    expect(s.flights).toBeGreaterThan(0);
    expect(s.airports.size).toBeGreaterThan(0);
  });
  it('throws for an answer that is not a list', () => { expect(() => inspectBoard({ error: 1 }, 'S', NOW)).toThrow('not a list'); });
});

describe('summarize', () => {
  const ok = (over) => ({ name: 'departures', stats: { rows: 100, flights: 90, unreadable: 0, unknownStatus: [], airports: new Map([['BCN', 'Barcelona']]), ...over } });
  it('exits 0 for readable boards and lists an airport that is missing, without failing', () => {
    const { lines, code } = summarize([ok(), ok({ airports: new Map([['ZZZ', 'Nowhere']]) })], ['BCN']);
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain('ZZZ Nowhere');
  });
  it.each([['a failed request', { name: 'arrivals', error: 'HTTP 500' }], ['no flight', ok({ flights: 0 })], ['mostly unreadable rows', ok({ unreadable: 60 })]])('exits 1 for %s', (_n, board) => {
    const { lines, code } = summarize([ok(), board], ['BCN']);
    expect(code).toBe(1);
    expect(lines.some((l) => l.startsWith('BROKEN'))).toBe(true);
  });
});
