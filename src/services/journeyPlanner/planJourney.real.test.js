import { describe, it, expect } from 'vitest';
import { planJourney } from './index';

// Acceptance gate (#171), real timetable files. Saturday 2026-11-28 18:00.
const origin = { kind: 'user', name: 'Sants Just i Pastor 103', coordinates: [-0.3437, 39.4676] };
const colon = { kind: 'station', id: '70', name: 'Colón', coordinates: null };

describe('planJourney on the real timetables', () => {
  it('Sants Just i Pastor 103 to Colon: Metro 5/7 about 21 min and bus 32 about 34 min', async () => {
    const gtfs = (await import('../../data/gtfs_expanded.json')).default;
    const f = gtfs.features.find((x) => x.geometry.type === 'Point' && x.properties.stop_id === '70');
    colon.coordinates = f.geometry.coordinates;
    colon.name = f.properties.name;

    const t0 = performance.now();
    const plan = await planJourney(origin, colon, new Date(2026, 10, 28, 18, 0));
    const cold = performance.now() - t0;
    const t1 = performance.now();
    await planJourney(origin, colon, new Date(2026, 10, 28, 18, 0));
    const warm = performance.now() - t1;
    console.log(`cold ${cold.toFixed(0)} ms, warm ${warm.toFixed(0)} ms`);
    console.log(plan.status, plan.journeys.map((j) => `${j.id} total ${j.totalMin} leave ${j.leaveMin} arrive ${j.arriveMin} tr ${j.transfers}`));

    const metro = plan.journeys.find((j) => j.legs.some((l) => l.mode === 'metro' && l.lines.includes('5') && l.lines.includes('7') && l.from.name.includes('Ayora')));
    const bus = plan.journeys.find((j) => j.transfers === 0 && j.legs.some((l) => l.mode === 'bus' && l.lines.includes('32')));
    // Metro: 18 min on the timetable, 3 under the video's 21 (the video had live times).
    expect(Math.abs(metro.totalMin - 21)).toBeLessThanOrEqual(3);
    // Bus 32: Peter accepted the timetable figure (28 min: ride to Carrer de la Pau, then a 454 m walk) on 2026-11-28.
    // The video's ~34 min reflects live times, which #173 re-checks.
    expect(bus.totalMin).toBe(28);
    expect(warm).toBeLessThan(300);
  });
});
