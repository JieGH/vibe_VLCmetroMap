import { describe, it, expect } from 'vitest';
import { codesFromBoards, codesFromRecording, isLogo } from './fetch_airline_logos.mjs';

describe('airline logo script', () => {
  it('collects the first two characters of every number, codeshares included', () => {
    const boards = { departures: { flights: [{ no: 'IB1082', also: ['LA1719', 'JL9406'] }] }, arrivals: { flights: [{ no: 'FR1', also: [] }] }, other: 1 };
    expect([...codesFromBoards(boards)].sort()).toEqual(['FR', 'IB', 'JL', 'LA']);
    expect(codesFromBoards({ departures: { flights: null } }).size).toBe(0);
  });
  it('reads the recording, skips a cut last line and ignores three-letter codes', () => {
    const text = `${JSON.stringify({ ev: 'lm' })}\n${JSON.stringify({ row: { iataCompania: 'fr', codigosCompania: 'FR,RYR,,U2' } })}\n{"row":{"iataComp`;
    expect([...codesFromRecording(text)].sort()).toEqual(['FR', 'U2']);
  });
  it('accepts only a small PNG', () => {
    const png = (n) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(n).fill(1)]);
    expect(isLogo(png(100))).toBe(true);
    expect(isLogo(png(60_000))).toBe(false);
    expect(isLogo(new TextEncoder().encode('<html>placeholder</html>'))).toBe(false);
  });
});
