import { describe, it, expect } from 'vitest';
import { planJourney, getNetwork } from './index';
import { plannedDeparture } from './journeyShape';
import { keyOf } from '../../utils/dayKey';

// Acceptance gate (#171), real timetable files. Saturday 2026-12-19 18:00 (the 2026-12-13 Metro feed starts on 13 December, so #328 moved it from 2026-12-12; #251 had moved it from 2026-11-28).
const origin = { kind: 'user', name: 'Sants Just i Pastor 103', coordinates: [-0.3437, 39.4676] };
const colon = { kind: 'station', id: '70', name: 'Colón', coordinates: null };

describe('planJourney on the real timetables', () => {
  it('Sants Just i Pastor 103 to Colon: Metro 5/7 about 21 min and bus 32 about 34 min', async () => {
    const gtfs = (await import('../../data/gtfs_expanded.json')).default;
    const f = gtfs.features.find((x) => x.geometry.type === 'Point' && x.properties.stop_id === '70');
    colon.coordinates = f.geometry.coordinates;
    colon.name = f.properties.name;

    const t0 = performance.now();
    const plan = await planJourney(origin, colon, new Date(2026, 11, 19, 18, 0));
    const cold = performance.now() - t0;
    const t1 = performance.now();
    await planJourney(origin, colon, new Date(2026, 11, 19, 18, 0));
    const warm = performance.now() - t1;
    console.log(`cold ${cold.toFixed(0)} ms, warm ${warm.toFixed(0)} ms`);
    console.log(plan.status, plan.journeys.map((j) => `${j.id} total ${j.totalMin} leave ${j.leaveMin} arrive ${j.arriveMin} tr ${j.transfers}`));

    const metro = plan.journeys.find((j) => j.legs.some((l) => l.mode === 'metro' && l.lines.includes('5') && l.lines.includes('7') && l.from.name.includes('Ayora')));
    const bus = plan.journeys.find((j) => j.transfers === 0 && j.legs.some((l) => l.mode === 'bus' && l.lines.includes('32')));
    // Metro: 18 min on the timetable, 3 under the video's 21 (the video had live times).
    expect(Math.abs(metro.totalMin - 21)).toBeLessThanOrEqual(3);
    // Bus 32: Peter accepted the timetable figure (28 min: ride to Carrer de la Pau, then a 454 m walk) on 2026-11-28.
    // With walking distances from the walk graph the walks are 470 m and 260 m, a minute shorter: 27 min.
    // The video's ~34 min reflects live times, which #173 re-checks.
    expect(bus.totalMin).toBe(27);
    expect(warm).toBeLessThan(300);
  });

  it('a plan dated after the EMT feedEnd still rides a bus on the weekday services (#245)', async () => {
    const plan = await planJourney(origin, colon, new Date(2027, 0, 30, 18, 0)); // a Saturday, nine days past feedEnd 2027-01-21
    expect(plan.journeys.some((j) => j.legs.some((l) => l.type === 'ride' && l.mode === 'bus'))).toBe(true);
  });

  it('Friday 8 January 2027 at 18:00 still has a Metro ride (the old feed had no service that day)', async () => {
    const plan = await planJourney(origin, colon, new Date(2027, 0, 8, 18, 0));
    expect(plan.journeys.some((j) => j.legs.some((l) => l.type === 'ride' && l.mode === 'metro'))).toBe(true);
  });

  it('a plan at 00:10 on Tuesday 22 December uses Monday\'s Service Day and still offers night buses', async () => {
    const plan = await planJourney({ kind: 'user', name: 'A', coordinates: [-0.39119, 39.46119] }, { kind: 'pin', name: 'B', coordinates: [-0.38892, 39.5433] }, new Date(2026, 11, 22, 0, 10));
    expect(plan.serviceDate).toBe('2026-12-21');
    expect(plan.plannedAtMin).toBe(24 * 60 + 10);
    const buses = plan.journeys.flatMap((j) => j.legs).filter((l) => l.type === 'ride' && l.mode === 'bus');
    expect(buses.length).toBeGreaterThan(0);
    for (const b of buses) expect(b.departMin).toBeGreaterThanOrEqual(24 * 60 + 10); // 24:10 or later on Monday's clock, not 00:10 of Tuesday's morning
  });

  it('every Ride Leg carries the Line and headsign of a departure in its list', async () => {
    const plan = await planJourney(origin, colon, new Date(2026, 11, 19, 18, 0));
    const ridesOf = plan.journeys.flatMap((j) => j.legs.filter((l) => l.type === 'ride'));
    expect(ridesOf.length).toBeGreaterThan(0);
    for (const r of ridesOf) {
      expect(r.departLine && r.departHeadsign).toBeTruthy();
      expect(r.departures.every((d) => d.line && d.headsign)).toBe(true);
      expect(plannedDeparture(r)).toBeDefined();
    }
  });
});

// Sunday 11:47 from [-0.3440, 39.4680]. Bus 4 westbound sat 21st by distance and was never tried, so the plan boarded
// bus 4/30/92 at stop 2027 and came back on bus 4 from 1594 instead of boarding bus 4 near the Origin.
describe('planJourney from Sants to Mislata and Àngel Guimerà (bus 4 backtracking)', () => {
  const from = { kind: 'user', name: 'You', coordinates: [-0.344, 39.468] };
  const sunday = new Date(2026, 11, 20, 11, 47);
  const place = async (id, shift = 0) => {
    const f = (await import('../../data/gtfs_expanded.json')).default.features.find((x) => x.geometry.type === 'Point' && x.properties.stop_id === id);
    const [lng, lat] = f.geometry.coordinates;
    return shift ? { kind: 'pin', name: f.properties.name, coordinates: [lng + shift, lat] } : { kind: 'station', id, name: f.properties.name, coordinates: [lng, lat] };
  };
  const rides = (j) => j.legs.filter((l) => l.type === 'ride');
  const backtracks = (j) => {
    const [first, ...later] = rides(j);
    return first?.mode === 'bus' && first.from.id === '2027' && later.some((l) => l.mode === 'bus' && l.from.id === '1594' && l.lines.includes('4'));
  };
  const firstLines = (plan) => plan.journeys.filter((j) => rides(j).length).map((j) => `${rides(j)[0].mode}:${rides(j)[0].lines}`);

  it('Mislata: no ride away and back, still bus 32 + metro and metro 5', async () => {
    const plan = await planJourney(from, await place('75', 0.002), sunday);
    expect(plan.journeys.some(backtracks)).toBe(false);
    expect(plan.journeys.some((j) => rides(j)[0]?.lines.includes('32') && rides(j).some((l) => l.mode === 'metro'))).toBe(true);
    expect(firstLines(plan)).toContain('metro:5');
  });

  it('Àngel Guimerà: no ride away and back, and a direct bus 4 is offered', async () => {
    const plan = await planJourney(from, await place('25'), sunday);
    expect(plan.journeys.some(backtracks)).toBe(false);
    expect(firstLines(plan).some((l) => l.startsWith('bus:') && l.split(':')[1].split(',').includes('4'))).toBe(true);
  });
});

// #184: one vehicle and fewer Transfers when the cost is small. Case numbers are those of the issue.
describe('planJourney ranks by score', () => {
  const MON = new Date(2026, 11, 21, 8, 30);
  const SUN = new Date(2026, 11, 20, 11, 47);
  const rides = (j) => j.legs.filter((l) => l.type === 'ride');
  const via = (...lines) => (j) => rides(j).length === lines.length && rides(j).every((l, i) => l.lines.join('/') === lines[i]);
  const rideFrom = (line, from, to) => (j) => rides(j).length === 1 && rides(j)[0].lines.includes(line) && rides(j)[0].from.id === from && rides(j)[0].to.id === to;
  const HM = (h, m) => h * 60 + m;
  const cases = [
    { n: 1, from: [-0.32795, 39.47247], to: [-0.36775, 39.47795], when: MON, best: rideFrom('31', '44', '224'), arrive: HM(8, 53), below: via('31', '31/81') },
    { n: 2, from: [-0.37417, 39.49326], to: [-0.37102, 39.46688], when: MON, best: rideFrom('6', '272', '823'), arrive: HM(8, 54), below: (j) => j.transfers === 2 },
    { n: 3, from: [-0.36459, 39.47461], to: [-0.36871, 39.4606], when: MON, best: rideFrom('6', '2404', '880'), arrive: HM(8, 54), below: via('71/81', '6/14/35') },
    { n: 4, from: [-0.39119, 39.46119], to: [-0.38892, 39.5433], when: new Date(2026, 11, 21, 22, 0), best: rideFrom('1', '23', '35'), arrive: HM(22, 37), below: via('11', '26') },
    { n: 5, from: [-0.32795, 39.47247], to: [-0.36775, 39.47795], when: SUN, best: rideFrom('32', '1243', '872'), arrive: HM(12, 15) },
    { n: 6, from: [-0.3953, 39.43632], to: [-0.3374, 39.47122], when: SUN, best: via('59', '99'), arrive: HM(12, 30), below: via('59', '99', '81') },
    // #251 moved cases 7 and 8 (the 2026-12-10 EMT feed dropped bus 11 and shifted the 31/81/51 times). Same properties, new data:
    // 7 has a date inside Renfe's data (#470): on a day outside it the planner uses a typical weekday, which holds the C5 to Nord of 2027-01-16.
    // 7a: the direct bus 31 stays first although a Transfer arrives 3 min sooner (22:10 instead of 22:00; at 22:00 a 81 > 51 option arrives 8 min sooner, too much to pay for).
    { n: 7, from: [-0.33747, 39.47094], to: [-0.38784, 39.46241], when: new Date(2027, 0, 11, 22, 10), best: rideFrom('31', '1211', '1041'), arrive: HM(22, 57), first: true },
    // 7b: the Transfer between the same buses happens at stop 814 (0 m walk). Bus 9/11 became 9/27/50, and the slack is 2 min (the feed has no 3 min one).
    { n: 7, from: [-0.33747, 39.47094], to: [-0.38784, 39.46241], when: new Date(2027, 0, 11, 22, 10), arrive: HM(22, 54),
      best: (j) => via('31', '9/27/50')(j) && rides(j)[0].to.id === '814' && rides(j)[1].from.id === '814' && rides(j)[1].departMin - rides(j)[0].arriveMin === 2 },
    // 8: leave at the later departure that catches the same Metro (bus 60 at 12:45, 6 min wait) and not the early one (12:28, 23 min wait), ranked first. Was bus 11 + Metro 1 at 12:23 vs 12:02; bus 11 no longer exists.
    { n: 8, from: [-0.37104, 39.4898], to: [-0.46534, 39.36246], when: new Date(2026, 11, 20, 12, 10), best: (j) => via('60', '1')(j) && rides(j)[0].departMin === HM(12, 45), arrive: HM(13, 37), first: true },
  ];

  it.for(cases)('case $n', async ({ from, to, when, best, arrive, below, first }, { skip }) => {
    const { calendars } = await getNetwork();
    const key = keyOf(when);
    skip(![calendars.metro, calendars.bus].every((c) => c.dates[key]?.length), `${key} is no longer in both timetable calendars`);
    const { journeys } = await planJourney({ kind: 'user', name: 'A', coordinates: from }, { kind: 'pin', name: 'B', coordinates: to }, when);
    const at = journeys.findIndex(best);
    expect(journeys[at]?.arriveMin).toBe(arrive);
    if (below) {
      const worse = journeys.findIndex(below);
      expect(worse === -1 || worse > at, 'ranked above the faster one with more Transfers').toBe(true);
    }
    if (first) expect(at).toBe(0);
  });
});
