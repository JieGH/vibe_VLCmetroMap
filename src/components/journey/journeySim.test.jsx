// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from 'vitest';
import JourneyUI from './JourneyUI';
import { createLiveFixChannel } from '../../services/liveTracking';
import { planJourney, getNetwork } from '../../services/journeyPlanner';
import { SCENARIOS, placeByName, pickJourney, trackFor, liveFor } from '../../dev/gpsSim/scenarios';
import { stopLookup } from '../../dev/gpsSim/track';
import { formatClock, firstRide } from '../../services/journeyPlanner/journeyShape';

const sim = vi.hoisted(() => ({ live: null, calls: [] }));
vi.mock('../../services/journeyPlanner', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, planJourney: vi.fn(real.planJourney) };
});
vi.mock('../../services/journeyPlanner/liveArrivals', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchLegArrivals: vi.fn(async (leg, toMin) => { sim.calls.push({ key: `${leg.mode}:${leg.from.id}`, at: Date.now() }); return sim.live?.(leg, toMin) ?? []; }),
}));

afterEach(() => { cleanup(); vi.useRealTimers(); sim.live = null; sim.calls = []; });
beforeAll(async () => { await planJourney({ kind: 'user', name: 'warm-up', coordinates: [-0.3437, 39.4676] }, placeByName({ kind: 'station', name: 'Colón' }), new Date(2026, 10, 28, 18, 0)); }, 60000);

const FIX_EVERY_S = 15;
const plans = [];

/** Plans for real, renders the journey UI, opens the picked Journey, presses GO and walks the track minute by minute. */
const run = async (scn, { go = true } = {}) => {
  const origin = { kind: 'user', name: 'Me', coordinates: scn.from.coordinates };
  const dest = placeByName(scn.to);
  const t0 = performance.now();
  const plan = await planJourney(origin, dest, new Date(scn.at));
  const planMs = performance.now() - t0;
  plans.push([scn.name, planMs]);
  const journey = pickJourney(plan, scn.pick);
  const index = plan.journeys.indexOf(journey);
  const track = trackFor(scn, journey, stopLookup(await getNetwork()));
  sim.live = scn.slips ? liveFor(scn, journey, plan.plannedAtMin) : null;

  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(scn.at));
  const wall0 = Date.now();
  const serviceMin = () => plan.plannedAtMin + (Date.now() - wall0) / 60000;
  const channel = createLiveFixChannel();
  const publish = async () => {
    const p = track(serviceMin());
    if (p) await act(async () => { channel.publish({ ...p, updatedAt: Date.now() }); });
  };
  const advance = (s) => act(async () => { await vi.advanceTimersByTimeAsync(s * 1000); });
  channel.publish({ ...track(serviceMin()), updatedAt: Date.now() });

  render(<JourneyUI origin={origin} destination={dest} onBack={() => {}} fixChannel={channel} />);
  for (let i = 0; i < 20 && !screen.queryAllByTestId('journey-row').length && !screen.queryByRole('status'); i += 1) await advance(0);
  await advance(0);
  const ui = () => screen.getByTestId('journey-ui').textContent;
  const out = { plan, journey, track, planMs, trace: [], listText: ui(), serviceMin, channel, wall0, P: plan.plannedAtMin };
  if (!go) return out;

  fireEvent.click(screen.getAllByTestId('journey-row')[index]);
  if (scn.choose != null) fireEvent.click(screen.getAllByTestId('ride-departure')[scn.choose]);
  out.detailText = ui();
  out.choosable = screen.getAllByTestId('journey-step').map((card) => card.querySelectorAll('button[data-testid="ride-departure"]').length);
  fireEvent.click(screen.getByTestId('journey-go'));

  const markerAt = () => screen.queryAllByTestId('stop-row').findIndex((r) => r.querySelector('svg.lucide-navigation'));
  const snap = () => {
    const text = screen.queryByTestId('journey-on-trip')?.textContent ?? '';
    return {
      min: Math.round((serviceMin() - plan.plannedAtMin) * 10) / 10,
      status: screen.queryAllByTestId('trip-step').map((s) => s.dataset.status),
      marker: markerAt(),
      missed: /Missed the (\d\d:\d\d)/.exec(text)?.[1] ?? null,
      arrived: /Arrived at/.test(text),
      text,
    };
  };
  out.trace.push(snap());
  const end = track.endMin - plan.plannedAtMin + 3;
  while ((serviceMin() - plan.plannedAtMin) < end) {
    for (let i = 0; i < 60 / FIX_EVERY_S; i += 1) { await advance(FIX_EVERY_S); await publish(); }
    out.trace.push(snap());
  }
  return out;
};


const SCN = Object.fromEntries(SCENARIOS.map((s) => [s.name, s]));
const at = (r, min) => r.trace.find((s) => s.min === min);
/** Index of the current step; the step count once arrived. */
const cur = (s) => (s.arrived ? s.status.length : s.status.indexOf('current'));
const firstMin = (r, test) => r.trace.find(test)?.min;
const lastRows = (r) => r.trace.filter((s) => s.marker >= 0).map((s) => s.marker);

/** What must hold in every trip: steps only move forward, the stop marker only moves forward, the user arrives, requests stay in budget. */
const everyTrip = (r) => {
  expect(r.planMs, 'planJourney after the first load').toBeLessThan(500);
  const steps = r.trace.map(cur);
  expect(steps, 'current step never goes back').toEqual([...steps].sort((a, b) => a - b));
  const marks = lastRows(r);
  expect(marks, 'stop marker never goes back').toEqual([...marks].sort((a, b) => a - b));
  expect(r.trace.at(-1).arrived, 'arrived at the end').toBe(true);
  const keys = new Set(sim.calls.map((c) => c.key));
  expect(keys.size, 'distinct stops asked (3 list + 2 detail)').toBeLessThanOrEqual(5);
  const perMinute = {};
  sim.calls.forEach((c) => { const m = Math.floor((c.at - r.wall0) / 60000); perMinute[m] = (perMinute[m] ?? 0) + 1; });
  expect(Math.max(0, ...Object.values(perMinute)), 'requests in one minute').toBeLessThanOrEqual(15); // 5 stops x 3 refreshes of 20 s
};

describe('journey emulation: planned Journeys followed by an emulated user', () => {
  it('metro-happy: leave, board on time, ride stop by stop, arrive', async () => {
    const r = await run(SCN['metro-happy']);
    const ride = firstRide(r.journey);
    const D = ride.departMin - r.P;
    expect(r.detailText).toMatch(new RegExp(`Leave within\\s*${r.journey.leaveMin - r.P} min`));
    expect(r.detailText).toContain(`Arrive ${formatClock(r.journey.arriveMin)}`);
    expect(r.trace[0].status).toEqual(['current', 'next', 'next']);
    expect(cur(at(r, D - 1))).toBe(1); // at the platform, waiting
    expect(at(r, D).status).toEqual(['done', 'done', 'current']); // the held departure carries the user onto the train
    expect(at(r, D).marker).toBe(0);
    expect(Math.max(...lastRows(r))).toBe(ride.stopIds.length - 2);
    expect(r.trace.at(-1).text).toContain(`Arrived at Colón, ${formatClock(r.journey.arriveMin)}`);
    expect(r.trace.some((s) => s.missed)).toBe(false);
    everyTrip(r);
  });

  it('bus-happy: bus 32 then the final walk', async () => {
    const r = await run(SCN['bus-happy']);
    const ride = firstRide(r.journey);
    expect(ride.lines).toContain('32');
    expect(at(r, ride.departMin - r.P).status).toEqual(['done', 'done', 'current', 'next']);
    expect(Math.max(...lastRows(r))).toBeGreaterThan(5);
    const walking = r.trace.find((s) => s.status[3] === 'current');
    expect(walking.min).toBeGreaterThanOrEqual(ride.arriveMin - r.P - 1);
    expect(firstMin(r, (s) => s.arrived)).toBeLessThanOrEqual(r.journey.arriveMin - r.P); // straight line beats the 1.3 street estimate
    expect(r.trace.some((s) => s.missed)).toBe(false);
    everyTrip(r);
  });

  it('slow-walker: misses the planned Metro, shows the missed note, rides the next one', async () => {
    const r = await run(SCN['slow-walker']);
    const ride = firstRide(r.journey);
    const next = ride.departures[1].atMin;
    expect(r.trace.at(-1).missed).toBe(formatClock(ride.departMin));
    expect(cur(at(r, next - r.P - 1))).toBe(1); // still waiting at the platform
    expect(cur(at(r, next - r.P))).toBe(2);
    expect(firstMin(r, (s) => s.arrived)).toBeGreaterThan(r.journey.arriveMin - r.P);
    everyTrip(r);
  });

  it('late-start: leaves 6 min late, missed note, next departure', async () => {
    const r = await run(SCN['late-start']);
    const ride = firstRide(r.journey);
    const next = ride.departures[1].atMin;
    expect(r.trace.at(-1).missed).toBe(formatClock(ride.departMin));
    expect(cur(at(r, ride.departMin - r.P))).toBe(0); // still walking when the planned train leaves
    expect(cur(at(r, next - r.P))).toBe(2);
    everyTrip(r);
  });

  it('choose-later-bus: the second departure picked before GO is the one the trip keeps', async () => {
    const r = await run(SCN['choose-later-bus']);
    const ride = firstRide(r.journey);
    const [first, chosen] = ride.departures.map((d) => d.atMin);
    expect(r.detailText).toMatch(new RegExp(`Leave within\\s*${chosen - first + (r.journey.leaveMin - r.P)} min`));
    expect(cur(at(r, first - r.P))).toBe(1); // the first departure passes, the user keeps waiting for the chosen one
    expect(cur(at(r, chosen - r.P))).toBe(2);
    everyTrip(r);
  });

  it.fails('choose-later-bus: skipping a departure on purpose is not reported as "Missed"', async () => {
    // Found bug: liveJourney sets missedMin from the plan's first departure once the clock passes it, even when the user chose a later one.
    const r = await run(SCN['choose-later-bus']);
    expect(r.trace.some((s) => s.missed)).toBe(false);
  });

  it('live-delay: the held departure follows a +2 min live slip', async () => {
    const r = await run(SCN['live-delay']);
    const ride = firstRide(r.journey);
    const D = ride.departMin - r.P;
    expect(at(r, D - 1).text).toContain(`Arrive ${formatClock(r.journey.arriveMin + 2)}`);
    expect(cur(at(r, D))).toBe(1); // 18:11 has passed, the train is announced for 18:13: still Board
    expect(cur(at(r, D + 1))).toBe(1);
  });

  it.fails('live-delay: a +6 slip (beyond LOCK_MATCH_MIN) keeps the user waiting to board', async () => {
    // Found bug: the lock stops following live past LOCK_MATCH_MIN, so the UI starts the Ride while the train is still at the stop.
    const r = await run(SCN['live-delay']);
    const D = firstRide(r.journey).departMin - r.P;
    expect(cur(at(r, D + 3))).toBe(1);
  });

  it.fails('live-delay: a delayed train is not reported as "Missed"', async () => {
    // Found bug: the plan's 18:11 counts as missed once the live departure moves later, though the user is waiting at the stop.
    const r = await run(SCN['live-delay']);
    expect(r.trace.some((s) => s.missed)).toBe(false);
  });

  it('gps-loss: 3 min without fixes mid-walk, the trip recovers and still catches the train', async () => {
    const r = await run(SCN['gps-loss']);
    const D = firstRide(r.journey).departMin - r.P;
    expect(cur(at(r, D))).toBe(2);
    everyTrip(r);
  });

  it.fails('gps-loss: the frozen last fix does not flag a false "Missed"', async () => {
    // Found bug: during a gap the last fix is not aged, so the walk estimate from it pushes the plan past the departure.
    const r = await run(SCN['gps-loss']);
    expect(r.trace.some((s) => s.missed)).toBe(false);
  });

  it('jitter: 25 m noise and 40 m accuracy still board and ride within a minute of the clean run', async () => {
    const r = await run(SCN.jitter);
    const ride = firstRide(r.journey);
    expect(cur(at(r, ride.departMin - r.P + 1))).toBe(2);
    expect(firstMin(r, (s) => s.arrived)).toBeLessThanOrEqual(r.journey.arriveMin - r.P + 1);
    everyTrip(r);
  });

  it('wrong-way: walking away for 3 min misses the planned train and takes the next', async () => {
    const r = await run(SCN['wrong-way']);
    const ride = firstRide(r.journey);
    const next = ride.departures[1].atMin;
    expect(cur(at(r, ride.departMin - r.P))).toBe(0);
    expect(r.trace.at(-1).missed).toBe(formatClock(ride.departMin));
    expect(cur(at(r, next - r.P))).toBe(2);
    everyTrip(r);
  });

  it('transfer: two rides, the stop marker runs on both, only the first ride is choosable', async () => {
    const r = await run(SCN.transfer);
    const [r1, r2] = r.journey.legs.filter((l) => l.type === 'ride');
    expect(r.journey.transfers).toBe(1);
    expect(r.choosable[1]).toBeGreaterThan(0);
    expect(r.choosable[2]).toBe(0);
    expect(r.trace[0].status).toHaveLength(5);
    expect(cur(at(r, r1.departMin - r.P))).toBe(2);
    expect(cur(at(r, r1.arriveMin - r.P + 1))).toBe(3); // boarding the second ride
    expect(cur(at(r, r2.departMin - r.P))).toBe(4);
    // stop rows of both rides sit in one list in the DOM: the second ride's rows start after the first ride's
    expect(Math.max(...r.trace.filter((s) => cur(s) === 4).map((s) => s.marker)) - r1.stopIds.length).toBe(r2.stopIds.length - 2);
    expect(r.trace.at(-1).text).toContain('Arrived at Alginet');
    everyTrip(r);
  });

  it('no-service: 03:00 shows "No service now" with the next morning, and asks nothing live', async () => {
    const r = await run(SCN['no-service'], { go: false });
    expect(r.plan.status).toBe('noServiceNow');
    expect(r.listText).toContain('No service now');
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
    expect(sim.calls).toHaveLength(0);
    expect(r.planMs).toBeLessThan(500);
  });

  it('walk-only: a destination within reach is one walking Journey that arrives', async () => {
    const r = await run(SCN['walk-only']);
    expect(r.plan.status).toBe('walkOnly');
    expect(r.plan.journeys).toHaveLength(1);
    expect(r.detailText).toContain('Leave now');
    expect(r.choosable).toEqual([0]);
    expect(r.trace[0].status).toEqual(['current']);
    expect(firstMin(r, (s) => s.arrived)).toBeLessThanOrEqual(r.journey.arriveMin - r.P);
    expect(r.trace.at(-1).text).toContain('Arrived at Colón');
    expect(sim.calls).toHaveLength(0);
    expect(r.planMs).toBeLessThan(500);
  });

  it('stale plan: with no catchable departure left the list re-plans from the fix, at most once a minute', async () => {
    const scn = SCN['metro-happy'];
    const r = await run(scn, { go: false });
    const spy = planJourney;
    spy.mockClear();
    const fix = () => act(async () => { r.channel.publish({ coordinates: scn.from.coordinates, accuracy: 5, updatedAt: Date.now() }); });
    let minutes = 0;
    while (!spy.mock.calls.length && minutes < 90) { await act(async () => { await vi.advanceTimersByTimeAsync(60000); }); await fix(); minutes += 1; }
    expect(minutes, 'not while departures are left').toBeGreaterThan(10);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].coordinates).toEqual(scn.from.coordinates); // from the current fix
    expect(spy.mock.calls[0][1].name).toBe('Colón');
    for (let i = 0; i < 5; i += 1) { await act(async () => { await vi.advanceTimersByTimeAsync(60000); }); await fix(); }
    expect(spy.mock.calls.length, 'a fresh plan is not stale: no re-plan loop').toBeLessThanOrEqual(2);
    const leave = /Leave within\s*(\d+) min/.exec(screen.getAllByTestId('journey-row')[0].textContent);
    expect(Number(leave[1])).toBeLessThanOrEqual(15); // the new plan has a departure to catch again
  });
});

afterAll(() => { console.log('planJourney after first load (ms):', plans.map(([n, ms]) => `${n} ${ms.toFixed(0)}`).join(', ')); });
