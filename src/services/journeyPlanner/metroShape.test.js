import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import gtfs from '../../data/gtfs_expanded.json';
import { sliceMetroTrack, setLine4Osm } from './metroShape';

// Ids are GTFS stop_id (gtfs_expanded.json), the Leg id space, not paradas_api.
const xy = (ids) => ids.map((id) => gtfs.features.find((f) => f.geometry.type === 'Point' && String(f.properties.stop_id) === String(id)).geometry.coordinates);
const AYORA_TO_COLON = ['122', '121', '120', '69', '70']; // L5/L7 (sampleJourneyPlan)

describe('sliceMetroTrack', () => {
  it('slices between the stops in either direction', () => {
    const fwd = sliceMetroTrack('5', xy(AYORA_TO_COLON));
    const back = sliceMetroTrack('5', xy([...AYORA_TO_COLON].reverse()));
    expect(fwd.length).toBeGreaterThan(5);
    expect(back).toHaveLength(fwd.length);
    expect(back[0][0]).toBeCloseTo(fwd[fwd.length - 1][0], 5);
    expect(fwd[0][0]).toBeCloseTo(xy(['122'])[0][0], 3);
  });

  it('uses the Return Track on a one-way section (Dr. Lluch to Cabanyal, L4/L6)', () => {
    for (const line of ['4', '6']) {
      const out = sliceMetroTrack(line, xy(['98', '99']));
      expect(out).not.toBeNull();
      expect(out.length).toBeGreaterThan(5);
    }
    // Cabanyal is 168 m off the outbound polyline, so only the Return Track can fit this leg.
    expect(sliceMetroTrack('8', xy(['98', '99']))).toBeNull();
  });

  it('uses the OSM alignment for L4 once loaded', () => {
    setLine4Osm(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../public/line4_osm.geojson'), 'utf8')));
    expect(sliceMetroTrack('4', xy(['98', '99']))).not.toBeNull();
    setLine4Osm(null);
  });

  it('returns null for an Off-Track Station (Machado on L5/L7) and for an unknown Line', () => {
    expect(sliceMetroTrack('5', xy(['70', '66']))).toBeNull();
    expect(sliceMetroTrack('7', xy(['66', '70']))).toBeNull();
    expect(sliceMetroTrack('99', xy(AYORA_TO_COLON))).toBeNull();
  });
});
