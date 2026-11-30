import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import gtfs from '../../data/gtfs_expanded.json';
import { sliceMetroTrack, setLine4Osm, loadLine4Osm } from './metroShape';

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

describe('loadLine4Osm', () => {
  const geo = { features: [{ geometry: { coordinates: [[0, 0], [1, 1]] } }] };
  it('shares one fetch, skips it once loaded, and forgets a failed one so the next call retries', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ json: async () => geo });
    vi.stubGlobal('fetch', fetchMock);
    await loadLine4Osm(); // fails quietly
    await Promise.all([loadLine4Osm(), loadLine4Osm()]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await loadLine4Osm();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    setLine4Osm(null);
    vi.unstubAllGlobals();
  });
  it('gives up on a hung fetch after 8 s so a later Leg retries', async () => {
    const ctrl = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(ctrl.signal);
    const fetchMock = vi.fn()
      .mockImplementationOnce((_u, { signal }) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))))
      .mockResolvedValue({ json: async () => geo });
    vi.stubGlobal('fetch', fetchMock);
    const hung = loadLine4Osm();
    ctrl.abort(); await hung;
    expect(timeout).toHaveBeenCalledWith(8000);
    await loadLine4Osm();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    setLine4Osm(null); vi.unstubAllGlobals(); timeout.mockRestore();
  });
});
