import { describe, it, expect } from 'vitest';
import { resolveLegShape, legColor, legCoords } from './journeyOverlay';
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
});
