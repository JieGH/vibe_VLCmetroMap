import { describe, it, expect } from 'vitest';
import {
  findSharedStops,
  stopKey,
  getMetrobusStops,
  getMetrobusLines,
  getMetrobusLineDetail,
  getSharedStops,
  splitMetrobusStops,
  METROBUS_COLOR,
} from './metrobusData';
import { MAP_REGION_BBOX } from '../utils/mapRegion';

const emt = (code, lng, lat) => ({ stopCode: code, coordinates: [lng, lat] });
const mb = (code, lng, lat) => ({ stopCode: code, coordinates: [lng, lat] });

describe('findSharedStops (#194)', () => {
  const emtStops = [emt('100', -0.4, 39.4), emt('2164', -0.3, 39.3)];

  it('pairs a stop with the same code within 50 m, so either network can look it up', () => {
    const shared = findSharedStops([mb('100', -0.4001, 39.4)], emtStops);
    expect([...shared]).toEqual(['100']);
    expect(shared.has(emtStops[0].stopCode)).toBe(true);
  });

  it('pairs 2164 like any other code: one place with two names', () => {
    expect(findSharedStops([mb('2164', -0.3, 39.3)], emtStops).has('2164')).toBe(true);
  });

  it('does not pair the same code at another place', () => {
    expect(findSharedStops([mb('100', -0.3, 39.3)], emtStops).size).toBe(0);
  });

  it('does not pair a different code at the same place', () => {
    expect(findSharedStops([mb('999', -0.4, 39.4)], emtStops).size).toBe(0);
  });
});

describe('MetroBus snapshot loader (#194)', () => {
  it('keys a stop by network and code', () => {
    expect(stopKey('metrobus', '2164')).toBe('metrobus:2164');
    expect(stopKey('emt', '2164')).not.toBe(stopKey('metrobus', '2164'));
  });

  it('serves only stops inside the map region, each with line short names', async () => {
    const stops = await getMetrobusStops();
    expect(stops.length).toBeGreaterThan(900);
    const [w, s, e, n] = MAP_REGION_BBOX;
    stops.forEach((st) => {
      expect(st.coordinates[0]).toBeGreaterThanOrEqual(w);
      expect(st.coordinates[0]).toBeLessThanOrEqual(e);
      expect(st.coordinates[1]).toBeGreaterThanOrEqual(s);
      expect(st.coordinates[1]).toBeLessThanOrEqual(n);
      expect(st.lines.length).toBeGreaterThan(0);
    });
  });

  it('serves lines in one yellow colour', async () => {
    const lines = await getMetrobusLines();
    expect(lines.length).toBeGreaterThan(90);
    lines.forEach((l) => expect(l.color).toBe(METROBUS_COLOR));
  });

  it('serves a line stops and shape per direction, lazily', async () => {
    const detail = await getMetrobusLineDetail('150');
    expect(detail.stops[0].length).toBeGreaterThan(5);
    expect(detail.shapes[0].length).toBeGreaterThan(10);
    expect(await getMetrobusLineDetail('no-such-line')).toBeNull();
  });

  it('shares real EMT stops, 2164 included', async () => {
    const shared = await getSharedStops();
    expect(shared.size).toBeGreaterThan(100);
    expect(shared.has('2164')).toBe(true);
  });
});

describe('splitMetrobusStops (#196)', () => {
  it('keeps MetroBus-only stops as MetroBus markers and hands Shared Stop lines to the EMT marker', () => {
    const stops = [{ stopCode: '1', lines: ['150'] }, { stopCode: '2', lines: ['151', '152'] }];
    const { only, sharedLines } = splitMetrobusStops(stops, new Set(['2']));
    expect(only).toEqual([{ stopCode: '1', lines: ['150'], network: 'metrobus' }]);
    expect(sharedLines.get('2')).toEqual(['151', '152']);
    expect(sharedLines.has('1')).toBe(false);
  });
});
