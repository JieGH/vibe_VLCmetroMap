import { describe, it, expect } from 'vitest';
import { tripProgress, currentStopIndex, NEAR_STOP_M } from './tripProgress';
import { SAMPLE_JOURNEY_PLAN } from './sampleJourneyPlan';

const AT = SAMPLE_JOURNEY_PLAN.plannedAtMin;
const bus = SAMPLE_JOURNEY_PLAN.journeys[1]; // walk, ride (AT+7 to AT+23, 12 stops), walk
const M_PER_DEG_LAT = 111195;
const nearBoarding = bus.legs[1].from.coordinates;
const off = ([lng, lat], m) => [lng, lat + m / M_PER_DEG_LAT];
const kinds = (p) => p.steps.map((s) => `${s.kind}:${s.status}`);

describe('tripProgress', () => {
  it('starts on the walk, then Board, Ride and the final walk', () => {
    expect(bus.legs.length).toBe(3);
    expect(kinds(tripProgress(bus, { nowMin: AT, position: off(nearBoarding, 300) }))).toEqual(['walk:current', 'board:next', 'ride:next', 'walk:next']);
    expect(kinds(tripProgress(bus, { nowMin: AT + 4, position: off(nearBoarding, NEAR_STOP_M - 5) }))).toEqual(['walk:done', 'board:current', 'ride:next', 'walk:next']);
    expect(kinds(tripProgress(bus, { nowMin: AT + 7, position: nearBoarding }))).toEqual(['walk:done', 'board:done', 'ride:current', 'walk:next']);
    expect(kinds(tripProgress(bus, { nowMin: AT + 23, position: [0, 0] }))).toEqual(['walk:done', 'board:done', 'ride:done', 'walk:current']);
  });

  it('stays on the walk beyond 40 m from the boarding stop', () => {
    const p = tripProgress(bus, { nowMin: AT + 4, position: off(nearBoarding, NEAR_STOP_M + 30) });
    expect(p.current).toBe(0);
  });

  it('arrives once the Destination is reached or the arrival time passes', () => {
    const dest = bus.legs[2].to.coordinates;
    expect(tripProgress(bus, { nowMin: AT + 25, position: dest }).arrived).toBe(true);
    expect(tripProgress(bus, { nowMin: bus.arriveMin, position: null }).arrived).toBe(true);
    expect(tripProgress(bus, { nowMin: AT + 25, position: off(dest, 300) }).arrived).toBe(false);
  });

  it('works without a position: the clock moves the trip along', () => {
    expect(tripProgress(bus, { nowMin: AT + 8, position: null }).steps[2].status).toBe('current');
  });
});

describe('currentStopIndex', () => {
  const leg = { stopIds: ['a', 'b', 'c', 'd'], departMin: 100, arriveMin: 109, stopOffsets: [0, 2, 5, 9] };
  it('follows the timetable offsets and the clock', () => {
    expect([99, 100, 101.9, 102, 104, 105, 108, 109, 120].map((n) => currentStopIndex(leg, n))).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
  });
  it('spreads the stops evenly when the Leg has no offsets', () => {
    const { stopOffsets, ...plain } = leg; // eslint-disable-line no-unused-vars
    expect(currentStopIndex(plain, 103)).toBe(1);
    expect(currentStopIndex(plain, 106)).toBe(2);
  });
  it('tracks the ride in tripProgress', () => {
    const ride = { ...bus, legs: [bus.legs[0], { ...bus.legs[1], stopOffsets: bus.legs[1].stopIds.map((_, i) => i) }, bus.legs[2]] };
    expect(tripProgress(ride, { nowMin: AT + 10, position: null }).stopIndex).toBe(3);
  });
});
