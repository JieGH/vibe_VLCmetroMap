import { describe, it, expect, vi } from 'vitest';
import { buildJourneyOverlay, legColor, resolveLegShape } from './journeyOverlay';
import { METROBUS_COLOR } from '../../utils/metrobusColor';

// A straight east-west line along lat 39.5, direction 0; stops A, B, C every ~0.01 deg.
const shape = Array.from({ length: 31 }, (_, i) => [-0.4 + i * 0.001, 39.5]);
vi.mock('../../data/metrobusData', () => ({
  getMetrobusLineDetail: vi.fn(async () => ({ shapes: { 0: shape } })),
  getMetrobusStops: vi.fn(async () => [
    { stopCode: 'A', coordinates: [-0.4, 39.5] }, { stopCode: 'B', coordinates: [-0.39, 39.5] },
    { stopCode: 'C', coordinates: [-0.38, 39.5] }, { stopCode: 'D', coordinates: [-0.37, 39.5] },
  ]),
}));
vi.mock('./walkRoute', () => ({ routeWalk: vi.fn() }));

const leg = {
  type: 'ride', mode: 'metrobus', lines: ['150'], headsign: 'X', departMin: 600, departures: [],
  stopIds: ['B', 'C', 'D'], stopNames: ['B', 'C', 'D'],
  from: { kind: 'busStop', network: 'metrobus', id: 'B', name: 'B', coordinates: [-0.39, 39.5] },
  to: { kind: 'busStop', network: 'metrobus', id: 'D', name: 'D', coordinates: [-0.37, 39.5] },
};

describe('MetroBus Ride Leg on the Journey Overlay (#208)', () => {
  it('is yellow', () => expect(legColor(leg)).toBe(METROBUS_COLOR));

  it('cuts the snapshot shape between boarding and alighting, and knows its stops', async () => {
    const cut = await resolveLegShape(leg);
    expect(cut[0][0]).toBeCloseTo(-0.39, 5);
    expect(cut.at(-1)[0]).toBeCloseTo(-0.37, 5);
    expect(cut.length).toBe(21);
    const o = buildJourneyOverlay({ journey: { legs: [leg] }, view: 'detail', step: { legIndex: -1, kind: 'walk' }, position: null }, new Map([[0, cut]]));
    expect(o.lines[0]).toMatchObject({ coords: cut, color: METROBUS_COLOR, dash: false });
    expect(o.dots.filter((d) => d.color === METROBUS_COLOR)).toHaveLength(3); // B, C, D
  });
});
