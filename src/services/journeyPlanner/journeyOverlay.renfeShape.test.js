import { describe, it, expect } from 'vitest';
import { resolveLegShape, legColor, legCoords, renfeShapeKeys } from './journeyOverlay';
import shapes from '../../data/renfe/shapes.json';
import { RENFE_COLORS } from '../../utils/renfeMapLayers';
import stations from '../../data/renfe/stations.json';

// Real data: a C1 Ride Leg Valencia Nord <> Gandia must lie on the track, not join the stops (#236).
const leg = (stopIds, line = 'C1') => {
  const xy = (id) => { const s = stations.find((x) => x.id === `renfe:${id}`); return [s.lon, s.lat]; };
  const place = (id) => ({ kind: 'station', network: 'renfe', id, coordinates: xy(id) });
  return { type: 'ride', mode: 'renfe', network: 'renfe', lines: [line], headsign: 'X', departMin: 600, departures: [], stopIds, from: place(stopIds[0]), to: place(stopIds.at(-1)) };
};

describe('Renfe Ride Leg shape from the real shapes (#236)', () => {
  const [nord, gandia] = ['65000', '69110'];

  it('draws Nord to Gandia on the track', async () => {
    const outward = leg([nord, gandia]);
    const cut = await resolveLegShape(outward);
    expect(cut.length).toBeGreaterThan(20);
    expect(cut[0]).not.toEqual(outward.from.coordinates);
    // every cut point is a vertex of the shape, or the projection of a stop onto it (both ends)
    const track = shapes['40_C1'].coords;
    const dM = (a, b) => Math.hypot((a[0] - b[0]) * 86000, (a[1] - b[1]) * 111000);
    cut.slice(1, -1).forEach((p) => expect(track.some((q) => dM(p, q) < 1)).toBe(true));
    expect(dM(cut[0], outward.from.coordinates)).toBeLessThan(250);
    expect(dM(cut.at(-1), outward.to.coordinates)).toBeLessThan(250);
  });

  it('cuts a mid-line leg between its own stations', async () => {
    const sagunt = '65200';
    const mid = leg([nord, sagunt], 'C6');
    const cut = await resolveLegShape(mid);
    const dM = (a, b) => Math.hypot((a[0] - b[0]) * 86000, (a[1] - b[1]) * 111000);
    expect(dM(cut[0], mid.from.coordinates)).toBeLessThan(250);
    expect(dM(cut.at(-1), mid.to.coordinates)).toBeLessThan(250);
    expect(cut.length).toBeGreaterThan(5);
  });

  it('names the shape keys: outward then _INV', () => {
    expect(renfeShapeKeys('C1')).toEqual(['40_C1', '40_C1_INV']);
    expect(shapes['40_C1'] && shapes['40_C1_INV']).toBeTruthy();
  });

  it('slices the right shape in both directions', async () => {
    const out = await resolveLegShape(leg([nord, gandia]));
    const back = await resolveLegShape(leg([gandia, nord]));
    expect(back.length).toBeGreaterThan(20);
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.003;
    expect(near(out[0], back.at(-1)) && near(out.at(-1), back[0])).toBe(true);
  });

  it('falls back to stop-to-stop (null) when no shape fits', async () => {
    const off = { ...leg([nord, gandia]), stopIds: [nord, '99999'] }; // unknown stop: the Leg's own end, far from every track
    off.to = { ...off.to, coordinates: [-3.7, 40.4] };
    expect(await resolveLegShape(off)).toBeNull();
    expect(legCoords(off).length).toBe(2);
  });

  it('is drawn in the official line colour', () => {
    expect(legColor({ ...leg([nord, gandia]), departures: [] })).toBe(RENFE_COLORS.C1);
  });

  it('has a colour for every line in stations.json', () => {
    const lines = new Set(stations.flatMap((s) => s.lines));
    lines.forEach((line) => expect(RENFE_COLORS[line], line).toBeTruthy());
  });
});
