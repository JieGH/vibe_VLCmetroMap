import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const { buildSnapshot } = createRequire(import.meta.url)('../../scripts/fetch_metrobus.cjs');

const BBOX = [-0.65, 39.02, -0.25, 39.68];
const route = (id, short, concesion = 'CV106') => ({ route_id: id, route_short_name: short, route_long_name: `Line ${short}`, concesion });
const stop = (code, lng, lat) => ({ stop_code: code, stop_name: `Stop ${code}`, stop_lat: lat, stop_lon: lng });
const line = (r, dir0, dir1 = [], shape0 = [[-0.4, 39.4], [-0.41, 39.41]]) => ({
  route: r,
  directions: { 0: { stops: dir0.map((c) => ({ stop_code: c })), shape: shape0 }, 1: { stops: dir1.map((c) => ({ stop_code: c })), shape: [] } },
});

describe('buildSnapshot shape simplification (#194)', () => {
  it('drops collinear shape points', () => {
    const shape = [[-0.4, 39.4], [-0.4001, 39.4], [-0.4002, 39.4], [-0.4003, 39.4]];
    const snap = buildSnapshot({ stops: [stop('1', -0.4, 39.4)], lines: [line(route('10', '10A'), ['1'], [], shape)] }, BBOX);
    expect(snap.details['10'].shapes[0]).toEqual([[-0.4, 39.4], [-0.4003, 39.4]]);
  });
});

describe('buildSnapshot (#194)', () => {
  const stops = [stop('1', -0.4, 39.4), stop('2', -0.42, 39.43), stop('3', -0.9, 39.5)];
  const snap = buildSnapshot({
    stops,
    lines: [
      line(route('10', '10A'), ['1', '2']),
      line(route('11', '11'), ['2', '3'], ['3', '2']),
      line(route('12', '12'), ['3']),
    ],
  }, BBOX);

  it('drops stops outside the map region', () => {
    expect(snap.stops.map((s) => s.stopCode)).toEqual(['1', '2']);
  });

  it('lists the short names of the lines serving each stop, once each', () => {
    expect(snap.stops.find((s) => s.stopCode === '2').lines).toEqual(['10A', '11']);
    expect(snap.stops.find((s) => s.stopCode === '1').lines).toEqual(['10A']);
  });

  it('keeps a line while any of its stops is inside, and drops the others', () => {
    expect(snap.lines.map((l) => l.shortName)).toEqual(['10A', '11']);
  });

  it('keeps per-direction stops (inside only) and shape per line', () => {
    expect(snap.details['11'].stops).toEqual({ 0: ['2'], 1: ['2'] });
    expect(snap.details['10'].shapes[0]).toEqual([[-0.4, 39.4], [-0.41, 39.41]]);
  });
});
