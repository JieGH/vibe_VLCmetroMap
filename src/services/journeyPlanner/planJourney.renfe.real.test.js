// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// #241 on the real files. Friday 2026-12-18 10:00 is inside the bundled Renfe calendar.
const FRI = new Date(2026, 11, 18, 10, 0);
const cabanyal = { kind: 'user', name: 'Cabanyal', coordinates: [-0.3347, 39.4702] };
const gandia = { kind: 'pin', name: 'Gandia', coordinates: [-0.1798, 38.9706] };
const benimaclet = { kind: 'user', name: 'Benimaclet', coordinates: [-0.3598, 39.4887] };
const xativa = { kind: 'pin', name: 'Xativa', coordinates: [-0.5245, 38.9921] };
const rides = (plan) => plan.journeys.flatMap((j) => j.legs.filter((l) => l.type === 'ride'));

// The planner keeps its network once per module load, so each case loads a fresh copy under its own flag.
const planner = async (search) => {
  vi.resetModules();
  window.history.replaceState({}, '', `/${search}`);
  return (await import('./index')).planJourney;
};
beforeEach(() => localStorage.clear());

describe('planJourney with Renfe (?renfeRoute=1)', () => {
  it('Cabanyal to Gandia offers a C1 Ride Leg', async () => {
    const planJourney = await planner('?renfeRoute=1');
    expect(rides(await planJourney(cabanyal, gandia, FRI)).some((l) => l.mode === 'renfe' && l.lines.includes('C1'))).toBe(true);
  });

  it('Benimaclet to Xativa changes from Metro to Renfe on foot at Valencia Nord', async () => {
    const planJourney = await planner('?renfeRoute=1');
    const plan = await planJourney(benimaclet, xativa, FRI);
    const j = plan.journeys.find((x) => x.legs.some((l) => l.mode === 'metro') && x.legs.some((l) => l.mode === 'renfe'));
    const at = j.legs.findIndex((l) => l.mode === 'renfe');
    expect(j.legs[at - 1]).toMatchObject({ type: 'walk', to: { kind: 'station', network: 'renfe', name: 'València-Estació del Nord' } });
  });

  it('never lists a regional-only train', async () => {
    const planJourney = await planner('?renfeRoute=1');
    const numbers = rides(await planJourney(cabanyal, gandia, FRI)).flatMap((l) => l.departures.map((d) => d.number));
    expect(numbers.some((n) => n?.startsWith('R'))).toBe(false);
  });
});

describe('Renfe Station as Destination (#239)', () => {
  it('Cabanyal to the Gandia station ends with a C1 leg', async () => {
    const planJourney = await planner('?renfeRoute=1');
    const station = { kind: 'station', network: 'renfe', id: 'renfe:69110', name: 'Gandia', coordinates: gandia.coordinates };
    const plan = await planJourney(cabanyal, station, FRI);
    expect(plan.journeys.some((j) => j.legs.filter((l) => l.type === 'ride').at(-1)?.lines.includes('C1'))).toBe(true);
  });
});

describe('planJourney with Renfe, further checks', () => {
  it('after the Renfe feedEnd it uses the matching weekday services', async () => {
    const planJourney = await planner('?renfeRoute=1');
    const later = new Date(2027, 1, 5, 10, 0); // a Friday three weeks past feedEnd 2027-01-15
    expect(rides(await planJourney(cabanyal, gandia, later)).some((l) => l.mode === 'renfe' && l.lines.includes('C1'))).toBe(true);
  });

  it('never uses more than 3 rides', async () => {
    const planJourney = await planner('?renfeRoute=1');
    const { journeys } = await planJourney(benimaclet, xativa, FRI);
    expect(journeys.length).toBeGreaterThan(0);
    journeys.forEach((j) => expect(j.legs.filter((l) => l.type === 'ride').length).toBeLessThanOrEqual(3));
  });
});

describe('planJourney with ?renfeRoute=0', () => {
  it('returns no Renfe legs', async () => {
    const planJourney = await planner('?renfeRoute=0');
    expect(rides(await planJourney(cabanyal, gandia, FRI)).some((l) => l.mode === 'renfe')).toBe(false);
  });
});
