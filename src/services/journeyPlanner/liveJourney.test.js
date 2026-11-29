import { describe, it, expect } from 'vitest';
import { liveJourney, mergeDepartures, arrivalsKey, byArrival } from './liveJourney';
import { leaveWithin, isLive, firstRide } from './journeyShape';
import { SAMPLE_JOURNEY_PLAN } from './sampleJourneyPlan';
import { walkTo, measuredPace, walkMinutesShown } from './walkPace';

const AT = SAMPLE_JOURNEY_PLAN.plannedAtMin; // 18:00
const metro = SAMPLE_JOURNEY_PLAN.journeys[0]; // walk 5 min (3 + 2 platform), departs AT+11, arrives AT+18
const AYORA = metro.legs[1].from.coordinates;
const M_PER_DEG_LAT = 111195;
const at = (metresNorth) => [AYORA[0], AYORA[1] + metresNorth / M_PER_DEG_LAT];
const ORIGIN = SAMPLE_JOURNEY_PLAN.origin;

describe('liveJourney: chosen departure', () => {
  it('a later catchable choice re-times the ride, Leave within and Arrive; earlier ones are not missed', () => {
    const base = liveJourney(metro, { nowMin: AT, origin: ORIGIN });
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, chosenDepartMin: AT + 21 });
    const ride = firstRide(j);
    expect(ride.departMin).toBe(AT + 21);
    expect(ride.arriveMin).toBe(AT + 28);
    expect(j.leaveMin).toBe(base.leaveMin + 10);
    expect(j.arriveMin).toBe(base.arriveMin + 10);
    expect(ride.departures.map((d) => d.missed)).toEqual([true, false, false, false]);
    expect(ride.missedMin).toBeUndefined();
  });

  it('later Legs shift with the choice', () => {
    const bus = SAMPLE_JOURNEY_PLAN.journeys[1];
    const a = liveJourney(bus, { nowMin: AT });
    const b = liveJourney(bus, { nowMin: AT, chosenDepartMin: firstRide(bus).departures[1].atMin });
    expect(b.arriveMin).toBeGreaterThan(a.arriveMin);
  });

  it('a choice no longer catchable falls back to the first catchable', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, chosenDepartMin: AT + 1 });
    expect(firstRide(j).departMin).toBe(AT + 11);
  });

  it('the lock beats the choice', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, lockedDepartMin: AT + 11, chosenDepartMin: AT + 31 });
    expect(firstRide(j).departMin).toBe(AT + 11);
  });
});

describe('liveJourney: catch and miss', () => {
  it('at the planned origin and time it keeps the plan: AT+1 missed, AT+11 planned and live', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN });
    const ride = firstRide(j);
    expect(ride.departMin).toBe(AT + 11);
    expect(ride.departures.map((d) => d.missed)).toEqual([true, false, false, false]);
    expect(isLive(j)).toBe(true);
    expect(j.legs[0].minutes).toBe(5);
    expect(leaveWithin(j, AT)).toBe(6);
    expect(j.arriveMin).toBe(AT + 18);
    expect(ride.missedMin).toBeUndefined();
  });

  it('re-times to the next catchable departure when the walk no longer fits, and says which one was missed', () => {
    const j = liveJourney(metro, { nowMin: AT + 7, origin: ORIGIN }); // ready at AT+12, the AT+11 left
    const ride = firstRide(j);
    expect(ride.departMin).toBe(AT + 21);
    expect(ride.departures.map((d) => d.missed)).toEqual([true, true, false, false]);
    expect(ride.missedMin).toBe(AT + 11);
    expect(isLive(j)).toBe(false); // the next one is a timetable departure
    expect(j.arriveMin).toBe(AT + 28);
    expect(j.totalMin).toBe(21);
  });

  it('recomputes the first walk from the position: closer is shorter, and "Leave within" follows', () => {
    const far = liveJourney(metro, { nowMin: AT, origin: { coordinates: at(-300) } });
    const near = liveJourney(metro, { nowMin: AT, origin: { coordinates: at(-60) } });
    expect(near.legs[0].metres).toBeLessThan(far.legs[0].metres);
    expect(near.legs[0].minutes).toBeLessThan(far.legs[0].minutes);
    expect(near.legs[0].platformMin).toBe(2);
    expect(leaveWithin(near, AT)).toBeGreaterThan(leaveWithin(far, AT));
  });

  it('re-times the first walk with its planned detour, and feeding the result back keeps it', () => {
    const walk = metro.legs[0];
    const detoured = { ...metro, legs: [{ ...walk, metres: 600, plannedMetres: 600 }, ...metro.legs.slice(1)] };
    const atStart = liveJourney(detoured, { nowMin: AT, origin: { coordinates: walk.from.coordinates } });
    expect(atStart.legs[0].metres).toBe(600);
    const half = liveJourney(atStart, { nowMin: AT, origin: { coordinates: at(-100) } }); // the result goes in again
    const direct = liveJourney(detoured, { nowMin: AT, origin: { coordinates: at(-100) } });
    expect(half.legs[0].metres).toBe(direct.legs[0].metres);
    expect(liveJourney(detoured, { nowMin: AT, origin: { coordinates: walk.to.coordinates } }).legs[0].metres).toBe(0);
  });

  it('uses the measured pace for the walk', () => {
    const slow = liveJourney(metro, { nowMin: AT, origin: { coordinates: at(-300) }, paceMps: 0.8 });
    const fast = liveJourney(metro, { nowMin: AT, origin: { coordinates: at(-300) }, paceMps: 2 });
    expect(slow.legs[0].minutes).toBeGreaterThan(fast.legs[0].minutes);
  });

  // The acceptance test: a simulated walk. The user starts 400 m out with the AT+11 train planned, walks at
  // 1.25 m/s, then stands still for 4 minutes. Catch holds while on pace and flips to missed, once and for good.
  it('simulated walk: catch holds on pace, flips to missed after a standstill', () => {
    let out = 400; // straight-line metres from the boarding stop
    const states = [];
    for (let minute = 0; minute <= 10; minute += 1) {
      const stopped = minute >= 3 && minute < 7;
      if (minute > 0 && !stopped) out = Math.max(0, out - (1.25 * 60) / 1.3); // the estimate is straight line x 1.3
      const j = liveJourney(metro, { nowMin: AT + minute, origin: { coordinates: at(-out) }, paceMps: 1.25 });
      const caught = !firstRide(j).departures.find((d) => d.atMin === AT + 11).missed;
      expect(caught).toBe(AT + minute + j.legs[0].minutes <= AT + 11); // reachable with the remaining walk plus platform
      states.push(caught);
    }
    expect(states.slice(0, 3)).toEqual([true, true, true]);
    expect(states.at(-1)).toBe(false);
    expect(states.join().replace(/(true,)+(false,?)+$/, '')).toBe(''); // true... then false..., no flip back
  });

  it('a locked departure stays planned wherever the position is (no boarding detection)', () => {
    const far = at(5000);
    const free = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: far } });
    const locked = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: far }, lockedDepartMin: AT + 11 });
    expect(firstRide(free).departMin).not.toBe(AT + 11);
    expect(firstRide(locked).departMin).toBe(AT + 11);
  });
});

describe('liveJourney: stale plans', () => {
  it('flags the Journey stale when no listed departure is catchable, and not otherwise', () => {
    expect(liveJourney(metro, { nowMin: AT, origin: ORIGIN }).stale).toBeUndefined();
    const late = liveJourney(metro, { nowMin: AT + 40, origin: ORIGIN }); // past every listed departure (last is AT+31)
    expect(late.stale).toBe(true);
    expect(firstRide(late).departures.every((d) => d.missed)).toBe(true);
  });

  it('a held (locked) departure is never stale', () => {
    expect(liveJourney(metro, { nowMin: AT + 40, origin: ORIGIN, lockedDepartMin: AT + 31 }).stale).toBeUndefined();
  });
});

describe('liveJourney: live departures', () => {
  const key = arrivalsKey(metro.legs[1]);

  it('replaces the Lines\' timetable departures in the same window and flags them live', () => {
    const live = [{ atMin: AT + 9, line: '5', headsign: 'Aeroport' }, { atMin: AT + 19, line: '5', headsign: 'Aeroport' }];
    const ride = mergeDepartures(metro.legs[1], live);
    // Line 5's AT+1 and AT+21... AT+1 <= AT+19 is dropped; AT+21 is after the live horizon and stays. Line 7 keeps the timetable.
    expect(ride.map((d) => [d.atMin, d.line, d.live])).toEqual([
      [AT + 9, '5', true], [AT + 11, '7', true], [AT + 19, '5', true], [AT + 21, '5', false], [AT + 31, '7', false],
    ]);
  });

  it('plans on a live departure flagged live: true', () => {
    const j = liveJourney({ ...metro, legs: [metro.legs[0], { ...metro.legs[1], departures: metro.legs[1].departures.map((d) => ({ ...d, live: false })) }] }, {
      nowMin: AT,
      origin: ORIGIN,
      arrivals: { [key]: [{ atMin: AT + 8, line: '5', headsign: 'Aeroport' }] },
    });
    const ride = firstRide(j);
    expect(ride.departMin).toBe(AT + 8);
    expect(ride.departures.find((d) => d.atMin === AT + 8).live).toBe(true);
    expect(isLive(j)).toBe(true);
    expect(j.arriveMin).toBe(AT + 15);
  });

  it('leaves a Ride Leg on the timetable when its stop has no live data', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, arrivals: { 'metro:999': [{ atMin: AT, line: '5' }] } });
    expect(firstRide(j).departures.map((d) => d.live)).toEqual(metro.legs[1].departures.map((d) => d.live));
  });
});

describe('liveJourney: later Legs', () => {
  const place = (id, coordinates) => ({ kind: 'busStop', id, name: id, coordinates });
  const A = place('A', ORIGIN.coordinates);
  const B = place('B', [ORIGIN.coordinates[0] + 0.001, ORIGIN.coordinates[1]]);
  const C = place('C', [ORIGIN.coordinates[0] + 0.01, ORIGIN.coordinates[1]]);
  const dep = (atMin) => ({ atMin, live: false, line: '9', headsign: 'X' });
  const ride = (from, to, departMin, arriveMin, deps) => ({ type: 'ride', mode: 'bus', lines: ['9'], headsign: 'X', from, to, stopIds: [from.id, to.id], stopNames: [from.id, to.id], departMin, arriveMin, departures: deps.map(dep) });
  const transfer = {
    id: 't', leaveMin: AT, arriveMin: AT + 40, totalMin: 40, transfers: 1, walkMetres: 0,
    legs: [
      { type: 'walk', from: ORIGIN, to: A, metres: 0, minutes: 0, platformMin: 0 },
      ride(A, B, AT + 10, AT + 20, [AT + 10, AT + 30]),
      ride(B, C, AT + 22, AT + 40, [AT + 22, AT + 32, AT + 42]),
    ],
  };

  it('keeps the connection when the first Leg is on time', () => {
    const j = liveJourney(transfer, { nowMin: AT, origin: ORIGIN });
    expect(j.legs[2].departMin).toBe(AT + 22);
    expect(j.arriveMin).toBe(AT + 40);
  });

  it('a late live departure shifts the Leg after it and re-times a missed connection to the next catchable one', () => {
    const j = liveJourney(transfer, { nowMin: AT, origin: ORIGIN, arrivals: { [arrivalsKey(transfer.legs[1])]: [{ atMin: AT + 14, line: '9', headsign: 'X' }] } });
    expect(j.legs[1].departMin).toBe(AT + 14);
    expect(j.legs[1].arriveMin).toBe(AT + 24); // same trip duration
    expect(j.legs[2].departMin).toBe(AT + 32); // AT+22 missed
    expect(j.legs[2].missedMin).toBe(AT + 22);
    expect(j.legs[2].arriveMin).toBe(AT + 50);
    expect(j.arriveMin).toBe(AT + 50);
  });
});

describe('pace feeds the walk', () => {
  it('walkTo and measuredPace agree on the default pace', () => {
    expect(walkTo(ORIGIN.coordinates, AYORA, measuredPace([]), 0).minutes).toBe(3);
  });
});

describe('liveJourney: missed note and GPS age', () => {
  const key = arrivalsKey(metro.legs[1]);

  it('a chosen later departure is not reported as missed', () => {
    const j = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, chosenDepartMin: AT + 21 });
    expect(firstRide(j).departMin).toBe(AT + 21);
    expect(firstRide(j).missedMin).toBeUndefined();
    expect(firstRide(liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA } })).missedMin).toBe(AT + 11);
  });

  it('a planned train that slipped later is not missed; one that left is', () => {
    const slipped = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, lockedDepartMin: undefined, arrivals: { [key]: [{ atMin: AT + 16, line: '7' }] } });
    expect(firstRide(slipped).departMin).toBe(AT + 16);
    expect(firstRide(slipped).missedMin).toBeUndefined();
    const left = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, arrivals: { [key]: [{ atMin: AT + 11, line: '7' }] } });
    expect(firstRide(left).missedMin).toBe(AT + 11);
  });

  it('originAgeMin shortens the first walk, keeping the platform time', () => {
    const far = at(-600); // about 8 min at 1.25 m/s
    const fresh = liveJourney(metro, { nowMin: AT, origin: { coordinates: far } }).legs[0];
    const aged = liveJourney(metro, { nowMin: AT, origin: { coordinates: far }, originAgeMin: 3 }).legs[0];
    expect(aged.minutes).toBe(fresh.minutes - 3);
    const over = liveJourney(metro, { nowMin: AT, origin: { coordinates: far }, originAgeMin: 99 }).legs[0];
    expect(over.minutes).toBe(fresh.platformMin);
    expect(over.exactMin).toBe(fresh.platformMin);
  });
  it('a fractional originAgeMin gives whole walk minutes on screen, and leg.minutes keeps planning', () => {
    const far = at(-600);
    const fresh = liveJourney(metro, { nowMin: AT, origin: { coordinates: far } }).legs[0];
    const aged = liveJourney(metro, { nowMin: AT, origin: { coordinates: far }, originAgeMin: 2.7183 }).legs[0];
    expect(aged.exactMin).toBeCloseTo(fresh.exactMin - 2.7183, 6);
    expect(aged.minutes).toBeCloseTo(fresh.minutes - 2.7183, 6); // the catch time still counts
    expect(Number.isInteger(walkMinutesShown(aged))).toBe(true);
    expect(walkMinutesShown(fresh)).toBe(Math.round(fresh.exactMin) + 1);
  });
});

describe('byArrival', () => {
  it('puts the earliest arrival on top and keeps plan order on ties', () => {
    const js = [{ id: 'a', arriveMin: 30 }, { id: 'b', arriveMin: 20 }, { id: 'c', arriveMin: 30 }, { id: 'd', arriveMin: 25 }];
    expect(byArrival(js).map((j) => j.id)).toEqual(['b', 'd', 'a', 'c']);
  });
});
