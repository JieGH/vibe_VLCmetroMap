// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { planJourney, getNetwork } from './index';
import { getDistance } from '../../utils/geoUtils';

// #246: a Destination 1.6 km from a Renfe station and past the 800 m reach of every stop gets a Ride, by the wider fallback pass.
const FRI = new Date(2026, 11, 18, 10, 0);
const FRI_EVENING = new Date(2026, 11, 18, 18, 0);
const cabanyal = { kind: 'user', name: 'Cabanyal', coordinates: [-0.3347, 39.4702] };
const rides = (plan) => plan.journeys.flatMap((j) => j.legs.filter((l) => l.type === 'ride'));

describe('walk reach fallback (#246)', () => {
  it('a pin 1.6 km from the Gandia Renfe station gets a Journey with a Renfe Ride', async () => {
    const net = await getNetwork();
    const station = net.stops.find((s) => s.mode === 'renfe' && s.name.includes('Gandia') && s.coordinates);
    const pin = { kind: 'pin', name: 'Village', coordinates: [station.coordinates[0], station.coordinates[1] + 1600 / 111320] };
    expect(net.near(pin.coordinates, 800)).toHaveLength(0);
    expect(getDistance(pin.coordinates, station.coordinates)).toBeGreaterThan(1500);
    const plan = await planJourney(cabanyal, pin, FRI);
    expect(plan.status).toBe('ok');
    expect(rides(plan).some((l) => l.mode === 'renfe')).toBe(true);
  });

  it('a plan that works at 800 m stays on the 800 m reach', async () => {
    const colon = { kind: 'station', name: 'Colon', coordinates: [-0.3667, 39.4701] };
    const sants = { kind: 'user', name: 'Sants', coordinates: [-0.3437, 39.4676] };
    const plan = await planJourney(sants, colon, new Date(2026, 11, 19, 18, 0));
    expect(rides(plan).some((l) => l.mode === 'metro')).toBe(true); // a date outside the Metro feed leaves only buses
    const ridden = plan.journeys.filter((j) => j.legs.some((l) => l.type === 'ride'));
    expect(ridden.length).toBeGreaterThan(0);
    for (const j of ridden) expect(j.legs[0].metres).toBeLessThanOrEqual(800 * 1.3 * 2); // street walk, under the graph cap
  });

  it('rides that walking beats today do not push the plan to tomorrow (#246 review)', async () => {
    // 3 km apart, no stop within 800 m of either end; at 18:00 the wider rides all arrive after the walk.
    const a = { kind: 'pin', name: 'A', coordinates: [-0.4183, 39.6008] };
    const b = { kind: 'pin', name: 'B', coordinates: [-0.4172, 39.5739] };
    const plan = await planJourney(a, b, FRI_EVENING);
    expect(plan.status).not.toBe('noServiceNow');
  });

  it('the widest pass stays fast (a pin 5 km from any stop)', async () => {
    const pin = { kind: 'pin', name: 'Far', coordinates: [-0.3667 + 0.05, 39.4701 + 0.02] };
    const t0 = performance.now();
    await planJourney(cabanyal, pin, FRI);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1500);
  });

  it('near() covers a radius wider than one grid cell', async () => {
    const net = await getNetwork();
    const c = net.stops.find((s) => s.coordinates).coordinates;
    const all = net.near(c, 5000);
    const brute = net.stops.filter((s) => s.coordinates && getDistance(c, s.coordinates) <= 5000);
    expect(all.length).toBe(brute.length);
  });
});

describe('long walk when no Ride exists (#247)', () => {
  // Inland, no stop within 5 km of either pin: a 4.3 km straight line is a 45 to 120 min walk.
  const a = { kind: 'pin', name: 'A', coordinates: [-0.84, 39.51] };
  const b = { kind: 'pin', name: 'B', coordinates: [-0.79, 39.51] };

  it('returns the walk instead of noJourney when it takes 45 to 120 min', async () => {
    const net = await getNetwork();
    expect(net.near(a.coordinates, 5000)).toHaveLength(0);
    const plan = await planJourney(a, b, FRI);
    expect(plan.status).toBe('walkOnly');
    expect(plan.journeys).toHaveLength(1);
    expect(plan.journeys[0].totalMin).toBeGreaterThanOrEqual(45);
    expect(plan.journeys[0].totalMin).toBeLessThanOrEqual(120);
  });

  it('still says noJourney past 120 min', async () => {
    const far = { kind: 'pin', name: 'Far', coordinates: [-0.64, 39.51] };
    expect((await planJourney(a, far, FRI)).status).toBe('noJourney');
  });
});
