import { describe, it, expect } from 'vitest';
import { sliceBusShape, loadBusShapes, trackOf, toMetres, metreFrame } from './busShape';
import { getDistance } from '../../utils/geoUtils';
import stops from '../../data/emt_stops.json';
import line4 from '../../data/stop-timetables/L4.json';

// ~0.001 deg lng = 85 m at this latitude
const east = [[0, 39.45], [0.002, 39.45], [0.004, 39.45]];
const west = [...east].reverse();

describe('sliceBusShape', () => {
  it('cuts between the projected stops', () => {
    const out = sliceBusShape([east], [[0.0005, 39.4501], [0.0035, 39.4499]]);
    expect(out).toHaveLength(3);
    expect(out[0][0]).toBeCloseTo(0.0005, 6);
    expect(out[0][1]).toBeCloseTo(39.45, 6);
    expect(out[1]).toEqual([0.002, 39.45]);
    expect(out[2][0]).toBeCloseTo(0.0035, 6);
  });

  it('rejects the wrong direction and picks the matching shape', () => {
    const stopsEast = [[0.0005, 39.45], [0.0035, 39.45]];
    expect(sliceBusShape([west], stopsEast)).toBeNull();
    const out = sliceBusShape([west, east], stopsEast);
    expect(out[0][0]).toBeCloseTo(0.0005, 6);
    expect(out.at(-1)[0]).toBeCloseTo(0.0035, 6);
  });

  it('returns null when a stop is too far from the shape', () => {
    expect(sliceBusShape([east], [[0.0005, 39.45], [0.0035, 39.4505]])).toBeNull();
  });
});

describe('a street the line takes twice', () => {
  // east along the street, a hop of 11 m north, then back west along it
  const loop = [[0, 39.45], [0.004, 39.45], [0.004, 39.4501], [0, 39.4501]];

  it('keeps the stops in order when the middle one is nearer the way back', () => {
    const out = sliceBusShape([loop], [[0.001, 39.45], [0.002, 39.45009], [0.003, 39.45]]);
    expect(out).not.toBeNull();
    expect(out[0][0]).toBeCloseTo(0.001, 6);
    expect(out.at(-1)[0]).toBeCloseTo(0.003, 6);
    expect(out).toHaveLength(2);
  });
});

describe('real data', () => {
  it('slices line 4 between consecutive real stops', async () => {
    const shapes = await loadBusShapes('4');
    expect(shapes.length).toBeGreaterThan(0);
    expect(await loadBusShapes('nope')).toBeNull();
    const byCode = new Map(stops.map((s) => [s.stopCode, s.coordinates]));
    const ids = line4.patterns[0].s.split(' ').slice(0, 6);
    const coords = ids.map((id) => byCode.get(id));
    expect(coords.every(Boolean)).toBe(true);
    const out = sliceBusShape(shapes, coords);
    expect(out).not.toBeNull();
    expect(getDistance(out[0], coords[0])).toBeLessThan(40);
    expect(getDistance(out.at(-1), coords.at(-1))).toBeLessThan(40);
  });
});

describe('trackOf', () => {
  it('does not divide by zero when two stops share a metre', () => {
    const shape = [[0, 0], [0.001, 0], [0.001, 0], [0.002, 0]]; // a repeated vertex: zero metres between the stops
    const { cum } = toMetres(shape, metreFrame(0));
    const track = trackOf({ shape, cum, hits: [{ i: 0, t: 1 }, { i: 2, t: 0 }, { i: 2, t: 1 }] }, [0, 1, 2]);
    expect(track.every((v) => Number.isFinite(v.index))).toBe(true);
  });
});
