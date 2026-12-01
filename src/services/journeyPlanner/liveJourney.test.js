import { describe, it, expect } from 'vitest';
import { liveJourney, mergeDepartures, arrivalsKey, byScore, liveJourneys } from './liveJourney';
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
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, chosen: { departMin: AT + 21, line: '5', headsign: 'Aeroport' } });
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
    const b = liveJourney(bus, { nowMin: AT, chosen: { departMin: firstRide(bus).departures[1].atMin, line: '32', headsign: "Plaça de l'Ajuntament" } });
    expect(b.arriveMin).toBeGreaterThan(a.arriveMin);
  });

  it('a choice no longer catchable falls back to the first catchable', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, chosen: { departMin: AT + 1, line: '5', headsign: 'Aeroport' } });
    expect(firstRide(j).departMin).toBe(AT + 11);
  });

  it('the lock beats the choice', () => {
    const j = liveJourney(metro, { nowMin: AT, origin: ORIGIN, locked: { departMin: AT + 11, line: '7', headsign: 'Torrent Avinguda' }, chosen: { departMin: AT + 31, line: '7', headsign: 'Torrent Avinguda' } });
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

  it('a locked departure stays planned wherever the position is (liveJourney does not detect boarding)', () => {
    const far = at(5000);
    const free = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: far } });
    const locked = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: far }, locked: { departMin: AT + 11, line: '7', headsign: 'Torrent Avinguda' } });
    expect(firstRide(free).departMin).not.toBe(AT + 11);
    expect(firstRide(locked).departMin).toBe(AT + 11);
  });
});

describe('liveJourney: a walk that is nearly over', () => {
  const bus = SAMPLE_JOURNEY_PLAN.journeys[1]; // bus 32 leaves AT+7, the next AT+20
  const stop = firstRide(bus).from.coordinates;
  const near = (m) => ({ coordinates: [stop[0], stop[1] + m / M_PER_DEG_LAT] });
  it('12 m from the stop, 12 s before the bus leaves: catchable, though the walk shows 1 min', () => {
    const j = liveJourney(bus, { nowMin: AT + 6.8, origin: near(12) });
    expect(firstRide(j).departMin).toBe(AT + 7);
    expect(j.legs[0].minutes).toBe(1);
  });
  it('250 m from the stop (200 s) the same bus is missed', () => {
    expect(firstRide(liveJourney(bus, { nowMin: AT + 6.8, origin: near(250) })).departMin).toBe(AT + 20);
  });
  it('the exact walk, not the rounded one, decides: 150 m (about 156 s) with 3 min left is catchable', () => {
    expect(firstRide(liveJourney(bus, { nowMin: AT + 4.3, origin: near(150) })).departMin).toBe(AT + 7);
  });
});

describe('liveJourney: on a trip', () => {
  const bus = SAMPLE_JOURNEY_PLAN.journeys[1]; // walk to AT+? , bus 32 AT+7 to AT+23, walk 7 min: arrives AT+30
  const [walk0, ride, walk2] = bus.legs;
  const far = { coordinates: [walk2.to.coordinates[0], walk2.to.coordinates[1] + 2000 / M_PER_DEG_LAT] }; // somewhere the walk 0 would be re-timed to
  const live = (trip, o = {}) => liveJourney(bus, { nowMin: AT + 12, origin: far, trip, ...o });

  it('Legs before the current step stay as planned: the first walk is not re-timed from a fix far away', () => {
    expect(live({ legIndex: 1, kind: 'ride', departMin: AT + 7 }).legs[0]).toBe(walk0);
  });
  it('the Leg being ridden runs on the effective departure and the Legs after it follow', () => {
    const j = live({ legIndex: 1, kind: 'ride', departMin: AT + 5 });
    expect(j.legs[1]).toMatchObject({ departMin: AT + 5, arriveMin: AT + 21 });
    expect(j.legs[1].missedMin).toBeUndefined();
    expect(j.legs[2].minutes).toBe(7);
    expect(j.arriveMin).toBe(AT + 28);
  });
  it('the ridden Leg keeps the "Missed" note it boarded with', () => {
    expect(live({ legIndex: 1, kind: 'ride', departMin: AT + 5, missed: { 1: AT + 1 } }).legs[1].missedMin).toBe(AT + 1);
    expect(live({ legIndex: 2, kind: 'walk', missed: { 1: AT + 1 } }).legs[1].missedMin).toBe(AT + 1);
  });
  it('a current walk after the ride is re-timed from the fix, and the arrival follows: 0 m from the Destination is now', () => {
    const j = live({ legIndex: 2, kind: 'walk', fix: { p: walk2.to.coordinates, min: AT + 12 } });
    expect(j.legs[2].metres).toBe(0);
    expect(j.arriveMin).toBe(AT + 12);
    expect(j.legs[1]).toBe(ride); // done: as planned
  });
  it('at a Board the user is at the stop since `since`: the departure is the first from then, not from the walk', () => {
    const at = { coordinates: ride.from.coordinates };
    expect(firstRide(live({ legIndex: 1, kind: 'board', since: AT + 6 }, { nowMin: AT + 6.5, origin: at })).departMin).toBe(AT + 7);
    expect(firstRide(live({ legIndex: 1, kind: 'board', since: AT + 7.5 }, { nowMin: AT + 10, origin: at })).departMin).toBe(AT + 20); // got there after the AT+7 left
  });

  describe('with a Transfer', () => {
    // The same bus again: ride 2 leaves at AT+25 and ends at AT+41; the final walk follows.
    const ride2 = { ...ride, from: ride.to, to: ride.from, stopIds: [...ride.stopIds].reverse(), stopNames: [...ride.stopNames].reverse(), departMin: AT + 25, arriveMin: AT + 41, departures: [{ atMin: AT + 25, live: false, line: '32', headsign: ride.headsign }, { atMin: AT + 35, live: false, line: '32', headsign: ride.headsign }] };
    const transfer = { ...bus, legs: [walk0, ride, ride2, walk2] };
    const at = (trip, locked, nowMin = AT + 26) => liveJourney(transfer, { nowMin, origin: { coordinates: ride2.from.coordinates }, trip, locked });
    it('the lock holds the departure of the Leg being boarded: a second Board too, not only the first ride', () => {
      const trip = { legIndex: 2, kind: 'board', since: AT + 24 };
      expect(at(trip, undefined).legs[2].departMin).toBe(AT + 25);
      expect(at(trip, { legIndex: 2, departMin: AT + 35, line: '32', headsign: ride.headsign }).legs[2].departMin).toBe(AT + 35);
    });
    it('a lock of another Leg does not apply', () => {
      const trip = { legIndex: 2, kind: 'board', since: AT + 24 };
      expect(at(trip, { legIndex: 1, departMin: AT + 35, line: '32', headsign: ride.headsign }).legs[2].departMin).toBe(AT + 25);
    });
    it('while the first ride is ridden the second still plans on the arrival of the first', () => {
      const j = liveJourney(transfer, { nowMin: AT + 10, trip: { legIndex: 1, kind: 'ride', departMin: AT + 14 } });
      expect(j.legs[1].arriveMin).toBe(AT + 30);
      expect(j.legs[2].departMin).toBe(AT + 35); // the AT+25 is missed by a late first ride
    });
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
    expect(liveJourney(metro, { nowMin: AT + 40, origin: ORIGIN, locked: { departMin: AT + 31, line: '7', headsign: 'Torrent Avinguda' } }).stale).toBeUndefined();
  });
});

describe('liveJourney: live departures', () => {
  const key = arrivalsKey(metro.legs[1]);

  it('replaces the Lines\' timetable departures in the same window and flags them live', () => {
    const live = [{ atMin: AT + 9, line: '5', headsign: 'Aeroport' }, { atMin: AT + 19, line: '5', headsign: 'Aeroport' }];
    const ride = mergeDepartures(metro.legs[1], live);
    // Line 5's AT+1 and AT+21 go: AT+21 is within the metro margin (2 min) of the last live one, AT+19. Line 7 keeps the timetable.
    expect(ride.map((d) => [d.atMin, d.line, d.live])).toEqual([
      [AT + 9, '5', true], [AT + 11, '7', true], [AT + 19, '5', true], [AT + 31, '7', false],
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
    const j = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, chosen: { departMin: AT + 21, line: '5', headsign: 'Aeroport' } });
    expect(firstRide(j).departMin).toBe(AT + 21);
    expect(firstRide(j).missedMin).toBeUndefined();
    expect(firstRide(liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA } })).missedMin).toBe(AT + 11);
  });

  it('a planned train that slipped later is not missed; one that left is', () => {
    const slipped = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, arrivals: { [key]: [{ atMin: AT + 16, line: '7', headsign: 'Torrent Avinguda' }] } });
    expect(firstRide(slipped).departMin).toBe(AT + 16);
    expect(firstRide(slipped).missedMin).toBeUndefined();
    const left = liveJourney(metro, { nowMin: AT + 12, origin: { coordinates: AYORA }, arrivals: { [key]: [{ atMin: AT + 11, line: '7', headsign: 'Torrent Avinguda' }] } });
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

describe('byScore', () => {
  const ids = (js) => byScore(js).map((j) => j.id);
  const direct = (id, arriveMin, extra) => ({ id, arriveMin, legs: [{ type: 'ride', mode: 'bus', departMin: 0, arriveMin }], ...extra });
  const stopAt = (k) => ({ kind: 'busStop', id: `${k}`, name: `${k}`, coordinates: at(k) });
  const bus = (id, from, to, times, minutes) => ({
    type: 'ride', mode: 'bus', lines: [id], headsign: id, from, to, stopIds: [], stopNames: [], departMin: times[0], arriveMin: times[0] + minutes,
    departures: times.map((atMin) => ({ atMin, live: false, line: id, headsign: id })),
  });
  const walk = (to, metres) => ({ type: 'walk', from: ORIGIN, to, metres, plannedMetres: metres, minutes: Math.ceil(metres / 75), platformMin: 0 });

  it('puts the lowest score on top and keeps plan order on ties', () => {
    expect(ids([direct('a', 30), direct('b', 20), direct('c', 30), direct('d', 25)])).toEqual(['b', 'd', 'a', 'c']);
  });

  it('keeps plan order on a tie even when GPS has shortened one walk', () => {
    expect(ids([direct('a', 30, { walkMetres: 500 }), direct('b', 30, { walkMetres: 20 })])).toEqual(['a', 'b']);
  });

  it('counts Transfers, so a direct ride stays above a Transfer 4 min sooner', () => {
    const leg = (departMin, arriveMin) => ({ type: 'ride', mode: 'bus', departMin, arriveMin });
    expect(ids([{ id: 't', arriveMin: 26, legs: [leg(0, 10), leg(12, 26)] }, direct('d', 30)])).toEqual(['d', 't']);
  });

  it('puts stale Journeys last', () => {
    expect(ids([direct('a', 10, { stale: true }), direct('b', 60), direct('c', 50)])).toEqual(['c', 'b', 'a']);
  });

  // A walks far to its stop, B less: equal arrivals, B ranks first by walking.
  const A = { id: 'A', legs: [walk(stopAt(450), 450), bus('A', stopAt(450), stopAt(5000), [AT + 10, AT + 40], 20)], arriveMin: AT + 30 };
  const B = { id: 'B', legs: [walk(stopAt(-150), 150), bus('B', stopAt(-150), stopAt(5000), [AT + 10, AT + 40], 20)], arriveMin: AT + 30 };
  const walkAll = (minutes) => ({ id: 'w', legs: [walk(stopAt(5000), minutes * 75)], arriveMin: AT + minutes });
  const rank = (nowMin, origin, plan = [B, A], ctx) => liveJourneys({ plannedAtMin: AT, journeys: plan }, () => ({ nowMin, origin: { coordinates: origin }, ...ctx })).map((j) => j.id);

  it('GPS movement alone does not reorder, the planned first walk counts', () => {
    expect(rank(AT, at(150))).toEqual(['B', 'A']);
    expect(rank(AT, at(440))).toEqual(['B', 'A']); // at A's stop
  });

  it('a fix from which the departure cannot be reached does not reorder: noise and distance look alike', () => {
    expect(rank(AT + 7, at(440))).toEqual(['B', 'A']);
    expect(firstRide(liveJourney(B, { nowMin: AT + 7, origin: { coordinates: at(440) } })).departMin).toBe(AT + 40); // the row itself says so
  });

  it('a departure that has left does reorder', () => {
    const later = { ...A, legs: [A.legs[0], { ...A.legs[1], departMin: AT + 14, departures: [AT + 14, AT + 40].map((atMin) => ({ atMin, live: false, line: 'A', headsign: 'A' })) }], arriveMin: AT + 34 };
    expect(rank(AT + 9, at(150), [B, later])).toEqual(['B', 'A']);
    expect(rank(AT + 10.5, at(150), [B, later])).toEqual(['A', 'B']);
  });

  it('the walk row does not move with GPS, pace or an old fix', () => {
    const w = walkAll(28); // 35 in the score, B 30.5, A 31.5
    const order = rank(AT, at(150), [B, A, w]);
    expect(rank(AT + 3, at(4000), [B, A, w])).toEqual(order);
    expect(rank(AT + 3, at(-3000), [B, A, w], { paceMps: 0.8, originAgeMin: 3 })).toEqual(order);
  });

  it('a live delay still reorders', () => {
    const arrivals = { [arrivalsKey(B.legs[1])]: [{ atMin: AT + 13, line: 'B', headsign: 'B' }] };
    expect(rank(AT, at(150), [B, A], { arrivals })).toEqual(['A', 'B']);
  });

  it('shows live minutes while it ranks by planned ones', () => {
    const [first] = liveJourneys({ plannedAtMin: AT, journeys: [B] }, () => ({ nowMin: AT, origin: { coordinates: at(-140) } }));
    expect(first.legs[0].metres).toBeLessThan(60);
  });
});

describe('liveJourney: platform time at a Transfer without a walk', () => {
  const two = (mode) => {
    const leg = (id, departMin, minutes, times) => ({ ...metro.legs[1], mode, lines: [id], departMin, arriveMin: departMin + minutes, departures: times.map((atMin) => ({ atMin, live: false, line: id, headsign: 'X' })) });
    return { ...metro, legs: [leg('1', AT + 5, 10, [AT + 5]), leg('2', AT + 17, 8, [AT + 16, AT + 17, AT + 30])] };
  };
  const boards = (mode) => liveJourney(two(mode), { nowMin: AT }).legs[1].departMin;

  it('a Metro change needs 2 min', () => {
    expect(boards('metro')).toBe(AT + 17); // off at +15
  });
  it('a same-stop bus change needs none', () => {
    expect(boards('bus')).toBe(AT + 16);
  });
});

describe('mergeDepartures: coverage per line and destination', () => {
  const tt = (atMin, line, headsign) => ({ atMin, live: false, line, headsign });
  const rideOf = (mode, departures) => ({ ...metro.legs[1], mode, departures });
  const view = (r) => r.map((d) => [d.atMin, d.line, d.headsign, d.live]);

  it('a live metro train at 20:30.67 hides the 20:31 timetable row: one row, live', () => {
    const leg = rideOf('metro', [tt(1231, '7', 'Torrent'), tt(1240, '7', 'Torrent')]);
    expect(view(mergeDepartures(leg, [{ atMin: 1230.67, line: '7', headsign: 'Torrent' }]))).toEqual([
      [1230.67, '7', 'Torrent', true], [1240, '7', 'Torrent', false],
    ]);
  });

  it('a bus 3.0 min early leaves one row', () => {
    const leg = rideOf('bus', [tt(1233, '7', 'Nord')]);
    expect(mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Nord' }]).map((d) => d.live)).toEqual([true]);
  });

  it('a timetable row beyond the margin stays', () => {
    const leg = rideOf('metro', [tt(1233.5, '7', 'Torrent')]);
    expect(mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Torrent' }]).map((d) => d.live)).toEqual([true, false]);
  });

  it('live only far ahead for one terminus keeps the other terminus\'s earlier timetable row', () => {
    const leg = rideOf('metro', [tt(1210, '7', 'Torrent'), tt(1212, '7', 'Llíria'), tt(1235, '7', 'Torrent')]);
    const ride = mergeDepartures(leg, [{ atMin: 1236, line: '7', headsign: 'Torrent' }]);
    expect(view(ride)).toEqual([[1212, '7', 'Llíria', false], [1236, '7', 'Torrent', true]]);
  });

  it('a live headsign unknown to the timetable covers the whole line', () => {
    const leg = rideOf('metro', [tt(1210, '7', 'Torrent'), tt(1212, '7', 'Llíria')]);
    expect(mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Other' }]).map((d) => d.live)).toEqual([true]);
  });

  it('a timetable row near a live row of the same line goes even when the feed labels another terminus', () => {
    const leg = rideOf('metro', [tt(1231, '7', 'Torrent'), tt(1250, '7', 'Llíria')]);
    const ride = mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Llíria' }, { atMin: 1260, line: '7', headsign: 'Llíria' }]);
    expect(view(ride).map((r) => r[3])).toEqual([true, true]);
  });

  it('a train to another terminus stays when the live row near it already is its own train', () => {
    const leg = rideOf('metro', [tt(1231, '7', 'Torrent'), tt(1232, '7', 'Llíria')]);
    expect(view(mergeDepartures(leg, [{ atMin: 1231, line: '7', headsign: 'Torrent' }]))).toEqual([[1231, '7', 'Torrent', true], [1232, '7', 'Llíria', false]]);
  });

  it('one live row hides one train: of two near it, only the nearest', () => {
    const leg = rideOf('metro', [tt(1229, '7', 'Torrent'), tt(1231.5, '7', 'Torrent'), tt(1250, '7', 'Llíria')]);
    const mislabelled = [{ atMin: 1231, line: '7', headsign: 'Llíria' }];
    expect(view(mergeDepartures(leg, mislabelled)).filter((r) => r[2] === 'Torrent')).toEqual([[1229, '7', 'Torrent', false]]);
  });

  it('two live rows with one label: the one that is not its own train is the mislabelled one', () => {
    const leg = rideOf('metro', [tt(1231, '7', 'Torrent'), tt(1233, '7', 'Llíria')]);
    const live = [{ atMin: 1231.2, line: '7', headsign: 'Llíria' }, { atMin: 1233, line: '7', headsign: 'Llíria' }];
    expect(view(mergeDepartures(leg, live)).map((r) => r[3])).toEqual([true, true]);
  });

  it('two real trains a minute apart are each matched to their own live row', () => {
    const leg = rideOf('bus', [tt(1230, '7', 'Nord'), tt(1231, '7', 'Nord'), tt(1240, '7', 'Nord')]);
    const ride = mergeDepartures(leg, [{ atMin: 1230.2, line: '7', headsign: 'Nord' }, { atMin: 1231.1, line: '7', headsign: 'Nord' }]);
    expect(view(ride).map((r) => [r[0], r[3]])).toEqual([[1230.2, true], [1231.1, true], [1240, false]]);
  });

  it('never adds another Line to the Leg', () => {
    const leg = { ...rideOf('metro', [tt(1231, '7', 'Torrent')]), lines: ['7'] };
    expect(view(mergeDepartures(leg, [{ atMin: 1225, line: '3', headsign: 'Torrent' }]))).toEqual([[1231, '7', 'Torrent', false]]);
  });

  it('live rows of one line and terminus within 0.5 min collapse', () => {
    const leg = rideOf('metro', [tt(1300, '7', 'Torrent')]);
    const ride = mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Torrent' }, { atMin: 1230.4, line: '7', headsign: 'Torrent' }, { atMin: 1230.4, line: '5', headsign: 'Aeroport' }]);
    expect(ride.filter((d) => d.live).map((d) => [d.atMin, d.line])).toEqual([[1230, '7'], [1230.4, '5']]);
    // strict (F0): "Torrent Av." is another terminus than "Torrent", so it is another vehicle
    expect(mergeDepartures(leg, [{ atMin: 1230, line: '7', headsign: 'Torrent' }, { atMin: 1230.4, line: '7', headsign: 'Torrent Av.' }]).filter((d) => d.live)).toHaveLength(2);
  });
});

describe('liveJourney: one live answer per stop serves every Leg there', () => {
  const legOf = (line, headsign, atMin) => ({ ...metro.legs[1], mode: 'bus', lines: [line], headsign, departMin: atMin, departures: [{ atMin, live: false, line, headsign }] });
  const a = { ...metro, legs: [metro.legs[0], legOf('4', 'Nord', AT + 11)] };
  const b = { ...metro, legs: [metro.legs[0], legOf('6', 'Sud', AT + 12)] };
  const arrivals = { [arrivalsKey(a.legs[1])]: [
    { atMin: AT + 10, line: '4', headsign: 'Nord' }, { atMin: AT + 8, line: '4', headsign: 'Sud' }, // the other way
    { atMin: AT + 13, line: '6', headsign: 'Sud' }, { atMin: AT + 6, line: '9', headsign: 'Nord' },
  ] };
  const rows = (j) => firstRide(liveJourney(j, { nowMin: AT, arrivals })).departures.map((d) => [d.line, d.atMin - AT, d.live]);

  it('each option takes its own Line and direction, never another', () => {
    expect(rows(a)).toEqual([['4', 10, true]]);
    expect(rows(b)).toEqual([['6', 13, true]]);
  });

  it('a live terminus is the Leg\'s when spelled alike, or when it is no headsign of the Line and one headsign contains it (F0, R4)', () => {
    const on = (line) => { const j = { ...metro, legs: [metro.legs[0], { ...legOf(line, 'Torrent Avinguda', AT + 11), mode: 'metro' }] }; return (headsign) => isLive(liveJourney(j, { nowMin: AT, arrivals: { [arrivalsKey(j.legs[1])]: [{ atMin: AT + 11, line, headsign }] } })); };
    expect(on('7')('Torrent Avinguda')).toBe(true);
    expect(on('7')('Torrent Av.')).toBe(true); // L7 has one Torrent headsign
    expect(on('1')('Torrent Avinguda')).toBe(true);
    expect(on('1')('Torrent')).toBe(false); // L1 has both: "Torrent" is a headsign of its own
    expect(on('1')('Torrent Av.')).toBe(false); // ambiguous on L1
  });
});

describe('liveJourney: departure identity', () => {
  const leg = {
    ...metro.legs[1],
    departMin: AT + 11,
    departLine: '5',
    departHeadsign: 'Aeroport',
    departures: [
      { atMin: AT + 11, live: false, line: '5', headsign: 'Aeroport' },
      { atMin: AT + 11, live: false, line: '7', headsign: 'Torrent' },
      { atMin: AT + 31, live: false, line: '5', headsign: 'Aeroport' },
    ],
  };
  const two = { ...metro, legs: [metro.legs[0], leg] };
  const ride = (j) => firstRide(j);

  it('plans on the first listed departure of a shared minute and records its line and headsign', () => {
    const r = ride(liveJourney(two, { nowMin: AT, origin: ORIGIN }));
    expect([r.departLine, r.departHeadsign, r.headsign]).toEqual(['5', 'Aeroport', 'Aeroport']);
  });

  it('a choice of the second line at the same minute plans on that line', () => {
    const r = ride(liveJourney(two, { nowMin: AT, origin: ORIGIN, chosen: { departMin: AT + 11, line: '7', headsign: 'Torrent' } }));
    expect([r.departLine, r.headsign]).toEqual(['7', 'Torrent']);
  });

  it('the choice survives a 2 min live slip and does not jump to the other line', () => {
    const slipped = { atMin: AT + 13, line: '7', headsign: 'Torrent' };
    const other = { atMin: AT + 12, line: '5', headsign: 'Aeroport' };
    const r = ride(liveJourney(two, { nowMin: AT, origin: ORIGIN, arrivals: { [arrivalsKey(leg)]: [slipped, other] }, chosen: { departMin: AT + 11, line: '7', headsign: 'Torrent' } }));
    expect([r.departMin, r.departLine]).toEqual([AT + 13, '7']);
  });

  it('a lock matches its own line first', () => {
    const arrivals = { [arrivalsKey(leg)]: [{ atMin: AT + 10, line: '5', headsign: 'Aeroport' }, { atMin: AT + 12.5, line: '7', headsign: 'Torrent' }] };
    const r = ride(liveJourney(two, { nowMin: AT, origin: ORIGIN, arrivals, locked: { departMin: AT + 11, line: '7', headsign: 'Torrent' } }));
    expect([r.departMin, r.departLine]).toEqual([AT + 12.5, '7']);
  });
});
