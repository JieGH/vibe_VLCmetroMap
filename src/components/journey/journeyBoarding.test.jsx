// @vitest-environment jsdom
// Replay of the field report of 2026-11-30: bus 71 from Barques to UPV, on Monday 2026-12-21 (#329: the 2026-12-23 EMT feed starts after 11-30; that Monday has the same 71 minutes, 10:01, 10:10, 10:19). Real planner and On trip UI, scripted bus, GPS and SAE.
import React, { useCallback, useMemo, useState } from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import JourneyUI from './JourneyUI';
import GetMeHereButton from './GetMeHereButton';
import { useJourneySheet } from './useJourneySheet';
import { useJourneyRoutes, distanceToPolylineM } from './useJourneyRoutes';
import { legShapeKey } from './useRouteReveal';
import { createLiveFixChannel } from '../../services/liveTracking';
import { planJourney } from '../../services/journeyPlanner';
import { firstRide } from '../../services/journeyPlanner/journeyShape';
import { legStopXY, buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { busMarkerTarget } from '../../services/journeyPlanner/busMarkerTarget';
import { placeByName } from '../../dev/gpsSim/scenarios';
import { moveBy } from '../../dev/gpsSim/track';
import { getDistance } from '../../utils/geoUtils';
import popular from '../../data/popular_places.json';

const sim = vi.hoisted(() => ({ live: () => [] }));
vi.mock('../../services/journeyPlanner/liveArrivals', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchLegArrivals: vi.fn(async (leg, toMin) => (leg.mode === 'bus' && leg.from.id === '2280' ? sim.live(toMin(Date.now())) : [])),
}));

afterEach(() => { cleanup(); vi.useRealTimers(); sim.live = () => []; });

const STOP = placeByName({ kind: 'busStop', name: "Barques - Plaça de l'Ajuntament" });
const UPV = { kind: 'landmark', id: 'upv', name: 'UPV', coordinates: popular.places[0].coordinates };
const ORIGIN = moveBy(STOP.coordinates, 60, 60);
const PLANNED = 610; // 10:10, service-day minutes
const AT_STOP = moveBy(STOP.coordinates, 12, 0);
const lerp = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);

/** The 71 as SAE shows it: the bus that leaves at `leaves`, then the one at 10:21 and 10:31. Under 1 min it reads "Pròxim", 30 s. */
const sae = (leaves) => (now) => [leaves, 621, 631].filter((m) => m > now)
  .map((m) => ({ atMin: m - now < 1 ? now + 0.5 : now + Math.floor(m - now), line: '71', headsign: 'Universitats', seenMs: Date.now() }));

// What the map draws for the first walk, through the real route hook and memoised as useJourneyMapOverlay does.
function Trip({ channel, seen, destination }) {
  const sheet = useJourneySheet({ landscape: false });
  const [overlay, setOverlay] = useState(null);
  const onOverlay = useCallback((o) => { sheet.onOverlay(o); setOverlay(o); }, [sheet.onOverlay]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = overlay && JSON.stringify([overlay.journey.id, overlay.journey.legs.map(legShapeKey)]);
  const journey = useMemo(() => overlay?.journey ?? null, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const { routes } = useJourneyRoutes(journey, overlay?.position ?? null, overlay?.step ?? null);
  seen(overlay, routes);
  return (
    <>
      <GetMeHereButton mode={sheet.mode} onClick={sheet.go} />
      <JourneyUI origin={seen.origin} destination={destination} onBack={() => {}} fixChannel={channel} onOverlayChange={onOverlay} goSignal={sheet.goSignal} />
    </>
  );
}

/**
 * Plans at 10:02, presses GO and plays `posAt(min, ride)` with a fix every 5 s, up to and including each minute asked for.
 * posAt null: no fix (the phone still ticks); `{ p, accuracy }`: a fix of that accuracy.
 */
const start = async ({ seconds = 0, posAt, origin = ORIGIN, dest = UPV, pick = (j) => firstRide(j)?.from.id === '2280', ride: want = { departMin: PLANNED, lines: ['71'] } }) => {
  const at = new Date(2026, 11, 21, 10, 2, seconds);
  const seen = (overlay, routes) => { seen.overlay = overlay; seen.routes = routes; };
  seen.origin = { kind: 'user', name: 'Me', coordinates: origin };
  const plan = await planJourney(seen.origin, dest, at);
  const journey = plan.journeys.find(pick);
  const ride = firstRide(journey);
  expect(ride).toMatchObject(want); // the fixture timetable still has the reported trip
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(at);
  const channel = createLiveFixChannel();
  channel.publish({ coordinates: origin, accuracy: 5, updatedAt: Date.now() });
  render(<Trip channel={channel} seen={seen} destination={dest} />);
  for (let i = 0; i < 20 && !screen.queryAllByTestId('journey-row').length; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  // Live times reorder the list: open rows until the one meant is open.
  for (let i = 0; i < plan.journeys.length && seen.overlay?.journey.id !== journey.id; i += 1) {
    if (seen.overlay) fireEvent.click(screen.getByLabelText('All journeys'));
    fireEvent.click(screen.getAllByTestId('journey-row')[i]);
  }
  expect(seen.overlay.journey.id).toBe(journey.id);
  fireEvent.click(screen.getByTestId('get-me-here'));
  let min = 602;
  const steps = [];
  const to = async (until) => {
    while (min < until - 1e-6) {
      min += 5 / 60;
      await act(async () => { 
        await vi.advanceTimersByTimeAsync(5000);
        const fix = posAt(min, ride);
        if (fix) channel.publish({ coordinates: fix.p ?? fix, accuracy: fix.accuracy ?? 5, updatedAt: Date.now() });
      });
      steps.push(step());
    }
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); }); // the walk router is async
  };
  const step = () => (/journey\.arrived|Arrived/.test(screen.getByTestId('journey-trip-header').textContent) ? 'arrived'
    : seen.overlay.step ? `${seen.overlay.step.kind}${seen.overlay.step.legIndex}` : 'none');
  const skip = (d) => { min += d; vi.setSystemTime(Date.now() + d * 60000); }; // the phone sleeps: no tick, no fix
  return { skip, to, step, steps, seen, ride, journey, arrive: () => Math.round(seen.overlay.journey.arriveMin), text: (i) => screen.getAllByTestId('trip-step')[i].textContent };
};

/** Walk to the stop, wait, ride the 71 stop by stop from `leaves` for `rideMin`, then walk to UPV. */
const rider = (leaves, { rideMin = 14, stopAt = AT_STOP } = {}) => (min, ride) => {
  if (min < 604) return ORIGIN;
  if (min < leaves) return lerp(ORIGIN, stopAt, Math.min(1, (min - 604) / 2));
  const xy = legStopXY(ride);
  const f = ((min - leaves) / rideMin) * (xy.length - 1);
  if (f < xy.length - 1) return lerp(xy[Math.floor(f)], xy[Math.floor(f) + 1], f % 1);
  return lerp(ride.to.coordinates, UPV.coordinates, Math.min(1, (min - leaves - rideMin) / 5));
};

describe('On trip against the user location (field report 2026-11-30)', () => {
  it('control: a bus on the planned minute is followed', async () => {
    const t = await start({ posAt: rider(PLANNED) });
    await t.to(609);
    expect(t.step()).toBe('board1');
    await t.to(612);
    expect(t.step()).toBe('ride1');
  }, 20000); // the first plan loads the network

  it('the bus marker follows the 71 at Board with its live row, and is gone on the Ride step (#192)', async () => {
    sim.live = sae(PLANNED);
    const t = await start({ posAt: rider(PLANNED) });
    const target = () => { const o = t.seen.overlay; return busMarkerTarget({ live: o.journey, planned: o.bus.planned, view: o.view, step: o.step, nowMs: o.bus.nowMs, toWall: o.bus.toWall, choiceKey: o.bus.choiceKey }); };
    await t.to(609);
    expect(t.step()).toBe('board1');
    const board = target();
    expect(board).toMatchObject({ legIndex: 1, line: '71', headsign: 'Universitats', stopId: '2280' });
    expect(board.row.targetMs).toBeGreaterThan(Date.now());
    expect(board.scheduledMs).not.toBeNull(); // the planned Journey still has the timetable departure
    await t.to(612);
    expect(t.step()).toBe('ride1');
    expect(target()).toBeNull();
  }, 20000);

  it('on the line past halfway to the second stop with the bus not due: Ride, the bus marker gone, the dot on the stop list', async () => {
    sim.live = sae(PLANNED);
    // Walks to the stop, then on along the line at 1.6 m/s from 10:05 (the second stop is 375 m on).
    const walkOn = (min, ride) => {
      if (min < 605) return rider(PLANNED)(min, ride);
      const xy = legStopXY(ride);
      let m = 1.6 * 60 * (min - 605);
      let k = 0;
      while (k < xy.length - 2 && m > getDistance(xy[k], xy[k + 1])) { m -= getDistance(xy[k], xy[k + 1]); k += 1; }
      return lerp(xy[k], xy[k + 1], Math.min(1, m / getDistance(xy[k], xy[k + 1])));
    };
    const t = await start({ posAt: walkOn });
    const target = () => { const o = t.seen.overlay; return busMarkerTarget({ live: o.journey, planned: o.bus.planned, view: o.view, step: o.step, nowMs: o.bus.nowMs, toWall: o.bus.toWall, choiceKey: o.bus.choiceKey }); };
    await t.to(606.5); // 144 m along, short of halfway (188 m), the bus due at 10:10
    expect(t.step()).toBe('board1');
    expect(target()).not.toBeNull();
    await t.to(608); // 288 m along, past halfway but short of the second stop, 2 min before the bus is due
    expect(t.step()).toBe('ride1');
    expect(target()).toBeNull();
    expect(screen.getByTestId('trip-gps-dot').dataset.weak).toBe('false');
  }, 20000);

  it('the timetable minute is put on the wall clock exactly, whatever the seconds the plan was made at (#192)', async () => {
    sim.live = sae(PLANNED);
    const t = await start({ posAt: rider(PLANNED), seconds: 41 });
    const o = t.seen.overlay;
    const target = busMarkerTarget({ live: o.journey, planned: o.bus.planned, view: o.view, step: o.step, nowMs: o.bus.nowMs, toWall: o.bus.toWall, choiceKey: o.bus.choiceKey });
    expect(o.bus.toWall(PLANNED)).toBe(new Date(2026, 11, 21, 10, 10, 0).getTime());
    expect(target.scheduledMs).toBe(new Date(2026, 11, 21, 10, 10, 0).getTime());
  }, 20000);

  it('A: the bus leaves 1.5 min early with the user on it: Ride, not Walk', async () => {
    const t = await start({ posAt: rider(608.5) });
    await t.to(609.9);
    expect(t.step()).toBe('ride1');
  });

  it('A: the step never goes from Board back to Walk', async () => {
    const t = await start({ posAt: rider(608.5) });
    await t.to(609.9);
    expect(t.steps.slice(t.steps.indexOf('board1'))).not.toContain('walk0');
  });

  describe('B: reaching the stop while the bus shows "Pròxim"', () => {
    const posAt = (min, ride) => (min < 609.5 ? ORIGIN : rider(610)(min, ride)); // steps up to the stop 30 s before it leaves
    it('holds the bus at the stop, not the one at 10:21', async () => {
      sim.live = sae(610);
      const t = await start({ posAt });
      await t.to(609.75);
      expect(t.step()).toBe('board1');
      expect(Math.round(t.seen.overlay.journey.legs[1].departMin)).toBe(PLANNED);
    });
    it('no "Missed the 10:10" while riding it', async () => {
      sim.live = sae(610);
      const t = await start({ posAt });
      await t.to(616);
      expect(t.text(1)).not.toMatch(/Missed/);
    });
    it('6 min into the ride (IMG_4813): Ride, not "walk back to Barques"', async () => {
      sim.live = sae(610);
      const t = await start({ posAt });
      await t.to(616);
      expect(t.step()).toBe('ride1');
    });
  });

  it('C: no fix within 40 m of the stop: riding the 71 is still a Ride', async () => {
    sim.live = sae(610);
    const t = await start({ posAt: rider(610, { stopAt: moveBy(STOP.coordinates, 45, 45) }) });
    await t.to(616);
    expect(t.step()).toBe('ride1');
  });

  it('D: on the Ride step (IMG_4815) the map draws no walk line that reaches the bus', async () => {
    const t = await start({ posAt: rider(PLANNED) });
    await t.to(617);
    expect(t.step()).toBe('ride1');
    const { journey, view, step } = t.seen.overlay;
    const bus = rider(PLANNED)(617, t.ride);
    const { lines } = buildJourneyOverlay({ journey, view, step, position: bus }, t.seen.routes); // what the map draws
    expect(lines.some((l) => !l.dash)).toBe(true);
    lines.filter((l) => l.dash).forEach((l) => expect(distanceToPolylineM(l.coords, bus)).toBeGreaterThan(500));
  });

  it('E: off the bus 4 min early and walking (IMG_4816): the final walk is current', async () => {
    const t = await start({ posAt: rider(PLANNED, { rideMin: 10 }) });
    await t.to(622.5); // half way along the final walk
    expect(t.step()).toBe('walk2');
  });

  it('E: the final walk shows the metres left', async () => {
    const t = await start({ posAt: rider(PLANNED, { rideMin: 10 }) });
    await t.to(622.5);
    expect(t.text(3)).not.toMatch(/500 m/);
  });

  it('E: standing at the Destination before the timetable says so is an arrival', async () => {
    const t = await start({ posAt: rider(PLANNED, { rideMin: 7 }) });
    await t.to(623);
    expect(t.step()).toBe('arrived');
  });

  it('F: the bus is 5 min late with no live row: the user at the stop is still on Board', async () => {
    const t = await start({ posAt: rider(615) });
    await t.to(613);
    expect(t.step()).toBe('board1');
  });

  it('the phone sleeps from before the stop until mid-ride: Ride, and the bus ridden is not "Missed"', async () => {
    sim.live = sae(610);
    const awake = rider(PLANNED, { stopAt: moveBy(STOP.coordinates, 45, 45) });
    const t = await start({ posAt: (min, ride) => awake(min > 608 && min < 615 ? 608 : min, ride) });
    await t.to(619);
    expect(t.step()).toBe('ride1');
    expect(t.text(1)).not.toMatch(/Missed/);
  });
});

describe('a walk after a Ride with no good fix runs on the clock (#186)', () => {
  const PIN = { kind: 'pin', name: 'Pin', coordinates: moveBy(placeByName({ kind: 'station', name: 'Colón' }).coordinates, 250, -150) };
  it('Metro: the last fix is from before boarding: the arrival does not jump, and the trip arrives', async () => {
    const AYORA = placeByName({ kind: 'station', name: 'Ayora' }).coordinates;
    const metro = { origin: AYORA, dest: PIN, pick: (j) => firstRide(j)?.mode === 'metro' && j.transfers === 0, ride: { mode: 'metro' } };
    let board = Infinity;
    const t = await start({ ...metro, posAt: (min) => (min < board ? AYORA : null) });
    board = t.ride.departMin - 0.5;
    const end = t.journey.arriveMin;
    const walk = t.journey.legs.at(-1);
    expect(walk.type).toBe('walk');
    await t.to(t.ride.arriveMin + 0.5);
    expect(t.step()).toBe(`walk${t.journey.legs.length - 1}`);
    expect(Math.abs(t.arrive() - end)).toBeLessThanOrEqual(1);
    expect(screen.getAllByTestId('trip-step').at(-1).textContent).toContain(`${walk.metres} m`); // the planned walk, not the metres from Ayora
    await t.to(end + 1.5);
    expect(t.step()).toBe('arrived');
  });
  it('bus: no GPS for its last 2 min and the walk: arrives on the planned minute', async () => {
    const t = await start({ posAt: (min, ride) => (min < 622 ? rider(PLANNED)(min, ride) : null) });
    const end = Math.round(t.journey.arriveMin);
    await t.to(t.ride.arriveMin + 1);
    expect(t.step()).toBe('walk2');
    expect(Math.abs(t.arrive() - end)).toBeLessThanOrEqual(1);
    await t.to(end + 1.5);
    expect(t.step()).toBe('arrived');
  });
  it('GPS lost half way along the final walk: the arrival holds still and the walk ends', async () => {
    const t = await start({ posAt: (min, ride) => (min < 626 ? rider(PLANNED)(min, ride) : null) });
    await t.to(627);
    expect(t.step()).toBe('walk2');
    const arrive = t.arrive();
    await t.to(arrive - 0.5);
    expect(t.step()).toBe('walk2');
    expect(t.arrive()).toBe(arrive);
    await t.to(arrive + 1);
    expect(t.step()).toBe('arrived');
  });
  it('weak fixes on the final walk, then good ones after the clock moved on: the steps never go back', async () => {
    const posAt = (min, ride) => (min > 618 && min < 627 ? { p: rider(PLANNED)(min, ride), accuracy: 120 } : rider(PLANNED)(min, ride));
    const t = await start({ posAt });
    await t.to(632);
    const order = ['walk0', 'board1', 'ride1', 'walk2', 'arrived'].filter((s) => t.steps.includes(s));
    expect(t.steps.filter((s, i) => s !== t.steps[i - 1])).toEqual(order);
    expect(t.step()).toBe('arrived');
  });
});

describe('Metro entrance: the last fix is within 150 m of the stop, then none (#330)', () => {
  const AYORA = placeByName({ kind: 'station', name: 'Ayora' }).coordinates;
  const TORRENT = placeByName({ kind: 'station', name: 'Torrent' });
  const from = moveBy(AYORA, 0, 300);
  const metro = { origin: from, dest: TORRENT, pick: (j) => firstRide(j)?.mode === 'metro' && j.transfers === 0, ride: { mode: 'metro' } };
  const walkEnd = 603 + 220 / 1.25 / 60;
  /** Walks to `door` m from the stop by walkEnd, then no fix; `after` (min, ride) gives fixes from then on, if any. */
  const go = (doorM, after = () => null) => start({ ...metro, posAt: (min, ride) => (min < walkEnd ? lerp(from, moveBy(AYORA, 0, doorM), (min - 603) / (walkEnd - 603)) : after(min, ride)) });
  it('80 m from the stop and the departure has passed: the Walk is done, not "Missed"', async () => {
    const t = await go(80);
    await t.to(t.ride.departMin + 8);
    expect(t.steps[t.steps.length - 1]).not.toBe('walk0');
    expect(t.text(1)).not.toMatch(/Missed/);
  });
  it('and at the get-off station the trip does not send the user back to the first station', async () => {
    const t = await go(80, (min, ride) => (min > ride.arriveMin + 1 ? moveBy(TORRENT.coordinates, 90, (min - ride.arriveMin) * 20) : null));
    await t.to(t.journey.arriveMin + 5);
    expect(t.steps.slice(t.steps.findIndex((s) => s !== 'walk0'))).not.toContain('walk0');
  });
  it('last fix far from the stop (well over 150 m), then none: the walk does not end by the clock', async () => {
    const t = await go(400);
    await t.to(t.ride.departMin + 8);
    expect(t.step()).toBe('walk0');
  });
});

describe('Leg 0 lost at the stop: a phone that slept, weak fixes, a bus stop (#330)', () => {
  const AYORA = placeByName({ kind: 'station', name: 'Ayora' }).coordinates;
  const TORRENT = placeByName({ kind: 'station', name: 'Torrent' });
  const V = 1.25 * 60; // m/min
  const walkM = (door) => (min) => moveBy(AYORA, 0, Math.max(door, 300 - V * Math.max(0, min - 603)));
  const metro = { origin: moveBy(AYORA, 0, 300), dest: TORRENT, pick: (j) => firstRide(j)?.mode === 'metro' && j.transfers === 0, ride: { mode: 'metro' } };
  const bFrom = moveBy(STOP.coordinates, 0, 300);
  const walkB = (door) => (min) => moveBy(STOP.coordinates, 0, Math.max(door, 300 - V * Math.max(0, min - 602)));
  /** Locked at 80 m from the stop at 10:06, opened at 10:26; `after` gives the fixes from 10:26 on, the first one 18 s late (null: none). */
  const slept = async (after, cfg = { ...metro, door: walkM(80) }) => {
    const t = await start({ ...cfg, posAt: (min, ride) => (min < 606 ? cfg.door(min) : min < 626.3 ? null : after?.(min, ride) ?? null) });
    await t.to(606);
    t.skip(20);
    return t;
  };
  it('opened at the stop, the first tick before the first fix: the trip waits for the fix, then boards', async () => {
    const t = await slept(() => AYORA);
    await t.to(626.2);
    expect(t.step()).toBe('walk0');
    await t.to(627);
    expect(t.step()).toBe('board1');
  }, 60000);
  it('opened 700 m away: the trip stays on Walk', async () => {
    const t = await slept(() => moveBy(AYORA, 0, 700));
    await t.to(627);
    expect(t.step()).toBe('walk0');
  }, 60000);
  it('opened underground, no fix at all: after the grace time the clock ends the Walk', async () => {
    const t = await slept();
    await t.to(626.2);
    expect(t.step()).toBe('walk0');
    await t.to(627.5);
    expect(t.step()).not.toBe('walk0');
  }, 60000);
  it('fresh fixes of 80 m accuracy that walk far away: the Walk is not ended by the clock', async () => {
    const t = await start({ ...metro, posAt: (min) => (min < 610 ? walkM(100)(min) : { p: moveBy(AYORA, 0, 100 + V * (min - 610)), accuracy: 80 }) });
    await t.to(t.ride.departMin + 8);
    expect(t.step()).toBe('walk0');
  }, 60000);
  it('a bus stop: locked 80 m from it and opened 700 m away, the trip stays on Walk as before #330', async () => {
    const t = await slept(() => moveBy(STOP.coordinates, 0, 700), { origin: bFrom, ride: { lines: ['71'] }, door: walkB(80) });
    await t.to(627);
    expect(t.step()).toBe('walk0');
  }, 60000);
  it('a bus stop: no fix at all after the sleep, the trip still stays on Walk', async () => {
    const t = await slept(null, { origin: bFrom, ride: { lines: ['71'] }, door: walkB(80) });
    await t.to(627.5); // past the grace time, before the last listed bus of 10:28
    expect(t.step()).toBe('walk0');
  }, 60000);
  it('a phone whose timers go on while hidden is no awake phone: opened 700 m away, the trip stays on Walk', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    try {
      const t = await start({ ...metro, posAt: (min) => (min < 606 ? walkM(80)(min) : min < 630.3 ? null : moveBy(AYORA, 0, 700)) });
      await t.to(606);
      hidden.mockReturnValue(true);
      await t.to(630);
      hidden.mockReturnValue(false);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      await t.to(631);
      expect(t.step()).toBe('walk0');
    } finally { hidden.mockRestore(); }
  }, 60000);
  it('weak fixes that walk far away and then stop: the last of them still says the user is not at the stop', async () => {
    const t = await start({ ...metro, posAt: (min) => (min < 610 ? walkM(100)(min) : min < 622 ? { p: moveBy(AYORA, 0, 100 + V * (min - 610)), accuracy: 80 } : null) });
    await t.to(t.ride.departMin + 8);
    expect(t.step()).toBe('walk0');
  }, 60000);
  it('underground fixes too weak to tell: the clock ends the Walk', async () => {
    const t = await start({ ...metro, posAt: (min) => (min < 606 ? walkM(80)(min) : { p: moveBy(AYORA, 0, 300), accuracy: 200 }) });
    await t.to(t.ride.departMin + 8);
    expect(t.step()).not.toBe('walk0');
  }, 60000);
});
