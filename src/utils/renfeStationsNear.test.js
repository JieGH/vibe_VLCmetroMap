import { describe, it, expect } from 'vitest';
import gtfs from '../data/gtfs_expanded.json';
import { renfeStationsNear } from './renfeStationsNear';
import stations from '../data/renfe/stations.json';
import { WALK_RADIUS_METRO_METRES } from './walkRadius';

const metro = (name) => gtfs.features.find((f) => f.geometry.type === 'Point' && f.properties.name === name).geometry.coordinates;

describe('renfeStationsNear', () => {
  it('matches Valencia-Estacio del Nord from Xàtiva Metro', () => {
    const r = renfeStationsNear(metro('Xàtiva'));
    expect(r.map((s) => s.id)).toContain('renfe:65000');
    expect(Math.round(r[0].distance)).toBe(31);
  });

  it('does not reach València-Cabanyal from Marítim (664 m) or Neptú (1086 m): outside the 450 m radius', () => {
    expect(renfeStationsNear(metro('Marítim'))).toEqual([]);
    expect(renfeStationsNear(metro('Neptú'))).toEqual([]);
    expect(renfeStationsNear(metro('Marítim'), 700).map((s) => s.id)).toEqual(['renfe:65003']);
  });

  it('is empty far from any Renfe station and sorted by distance with walk minutes', () => {
    expect(renfeStationsNear(metro('Marítim'))).toEqual([]);
    const r = renfeStationsNear([-0.3772, 39.4669], 5000);
    expect(r.length).toBeGreaterThan(1);
    expect(r.map((s) => s.distance)).toEqual([...r.map((s) => s.distance)].sort((a, b) => a - b));
    expect(r[0].walkMin).toBeGreaterThan(0);
    expect(WALK_RADIUS_METRO_METRES).toBe(450);
  });

  it('never matches a Regional-only station', () => {
    const teruel = stations.find((s) => s.id === 'renfe:67200');
    expect(teruel.lines).toEqual([]);
    expect(renfeStationsNear([teruel.lon, teruel.lat], 1000)).toEqual([]);
    // Regional trains to Zaragoza are filed under C5 (ADR-0020), but give their stations no C5: Teruel has none above. The C5 itself runs to Nord from 2027-01-16.
    expect(stations.find((s) => s.id === 'renfe:65000').lines).toEqual(['C1', 'C2', 'C3', 'C5', 'C6']);
    expect(stations.filter((s) => s.lines.includes('C5'))).toHaveLength(16);
  });
});
