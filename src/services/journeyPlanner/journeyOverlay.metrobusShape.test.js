import { describe, it, expect } from 'vitest';
import { resolveLegShape } from './journeyOverlay';

// Real data: line 161 is operator route 135. Stops 4083 > 4027 (direction 1) must follow the road, not join the stops.
describe('MetroBus Ride Leg shape from the real snapshot (#211)', () => {
  it('follows the road between its stops', async () => {
    const stopIds = ['4083', '4092', '481', '482', '483', '484', '485', '487', '4028', '4027'];
    const stops = (await import('../../data/metrobus/stops.json')).default;
    const xy = (id) => stops.find((s) => s.stopCode === id).coordinates;
    const leg = {
      type: 'ride', mode: 'metrobus', network: 'metrobus', lines: ['161'], headsign: 'X', departMin: 600, departures: [],
      stopIds, from: { kind: 'busStop', network: 'metrobus', id: '4083', coordinates: xy('4083') },
      to: { kind: 'busStop', network: 'metrobus', id: '4027', coordinates: xy('4027') },
    };
    const cut = await resolveLegShape(leg);
    expect(cut?.length).toBeGreaterThan(stopIds.length * 2);
  });
});
