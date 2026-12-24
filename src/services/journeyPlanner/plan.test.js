import { describe, it, expect } from 'vitest';
import { buildNetwork } from './buildNetwork';
import { plan, MAX_LATER_THAN_BEST_MIN } from './plan';
import { journeyScore } from './journeyScore';
import { liveJourney, byScore } from './liveJourney';
import { getDistance } from '../../utils/geoUtils';

// Fixture: metro 5 and 7 share A(1) > B(2) > C(3); bus 9 runs X(100) > Y(101). Y is ~170 m from B.
// 0.001 deg lat = 111 m, 0.001 deg lon = ~86 m.
const day = (...keys) => Object.fromEntries(keys.map((k) => [k, ['S']]));
const calendar = { feedEnd: '20261231', dates: day('20261127', '20261128') };
const metroPat = { h: 'C', s: '1 2 3', o: '0 5 10' };
const metro = {
  calendar,
  lines: [
    { line: '5', patterns: [metroPat], starts: { S: { 0: [540, 15, 15, 940] } } }, // 9:00, 9:15, 9:30, 25:10
    { line: '7', patterns: [metroPat], starts: { S: { 0: [545, 15, 15] } } },
  ],
  places: {
    1: { name: 'Alfa', coordinates: [-0.37, 39.46] },
    2: { name: 'Beta', coordinates: [-0.37, 39.48] },
    3: { name: 'Gamma', coordinates: [-0.37, 39.5] },
  },
};
const bus = {
  calendar,
  lines: [{ line: '9', patterns: [{ h: 'Y', s: '100 101', o: '0 15' }], starts: { S: { 0: [540, 30] } } }],
  places: { 100: { name: 'Xenon', coordinates: [-0.38, 39.46] }, 101: { name: 'Ypsilon', coordinates: [-0.372, 39.48] } },
};
const net = buildNetwork({ metro, bus });
const at = (h, m, d = 28) => new Date(2026, 10, d, h, m);
const nearBusX = { kind: 'user', name: 'You', coordinates: [-0.38, 39.4602] };
const nearA = { kind: 'user', name: 'You', coordinates: [-0.37, 39.4602] };
const nearC = { kind: 'pin', name: 'Pin', coordinates: [-0.37, 39.5002] };

describe('plan', () => {
  it('chains bus, walk and metro for a Metro<->bus Transfer', () => {
    const p = plan(net, nearBusX, nearC, at(8, 55));
    expect(p.status).toBe('ok');
    expect(p.serviceDate).toBe('2026-11-28');
    const j = p.journeys[0];
    expect(j.transfers).toBe(1);
    expect(j.legs.map((l) => (l.type === 'walk' ? 'walk' : l.mode))).toEqual(['walk', 'bus', 'walk', 'metro', 'walk']);
    expect(j.legs[2].platformMin).toBe(2);
    expect(j.arriveMin).toBe(566);
    expect(j.totalMin).toBe(566 - 535);
  });

  it('merges lines on the same stop pair into one Ride Leg with next departures', () => {
    const j = plan(net, nearA, nearC, at(8, 55)).journeys[0];
    const ride = j.legs.find((l) => l.type === 'ride');
    expect(ride.lines).toEqual(['5', '7']);
    expect(ride.stopIds).toEqual(['1', '2', '3']);
    expect(ride.departures).toHaveLength(4);
    expect(ride.departures.map((d) => [d.atMin, d.line, d.live])).toEqual([[540, '5', false], [545, '7', false], [555, '5', false], [560, '7', false]]);
    expect(j.id).toBe('w|metro:5,7:1>3|w');
  });

  it('plans after midnight on the previous Service Day', () => {
    const p = plan(net, nearA, nearC, at(0, 30));
    expect(p.serviceDate).toBe('2026-11-27');
    expect(p.plannedAtMin).toBe(1470);
    expect(p.journeys[0].legs.find((l) => l.type === 'ride').departMin).toBe(1510);
  });

  it('reports noServiceNow and returns the next Service Day', () => {
    // At default pace walking would beat the 9:00 train; it must not hide "No service now".
    const p = plan(net, nearA, nearC, at(3, 0));
    expect(p.status).toBe('noServiceNow');
    expect(p.serviceDate).toBe('2026-11-28');
    expect(p.journeys.flatMap((j) => j.legs).find((l) => l.type === 'ride').departMin).toBe(540); // a long walk may come first (#247)
  });

  it('returns one walking Journey when the Destination is within the walk radius', () => {
    const near = { kind: 'pin', name: 'Pin', coordinates: [-0.37, 39.4622] };
    const p = plan(net, nearA, near, at(9, 0));
    expect(p.status).toBe('walkOnly');
    expect(p.journeys).toHaveLength(1);
    expect(p.journeys[0].legs.map((l) => l.type)).toEqual(['walk']);
  });

  it('returns the walk when nothing runs today or tomorrow and it takes 45 to 120 min (#247)', () => {
    const p = plan(net, nearA, nearC, at(3, 0, 30));
    expect(p.status).toBe('walkOnly');
    expect(p.journeys.map((j) => j.legs.map((l) => l.type))).toEqual([['walk']]);
    expect(p.journeys[0].totalMin).toBeGreaterThanOrEqual(45);
  });

  it('keeps a 45 to 120 min walk beside tomorrow\'s ride under "No service now" (#247, decision 4)', () => {
    const p = plan(net, nearA, nearC, at(3, 0));
    expect(p.status).toBe('noServiceNow');
    const walk = p.journeys.find((j) => j.legs.every((l) => l.type === 'walk'));
    expect(walk.totalMin).toBeGreaterThanOrEqual(45);
    expect(walk.totalMin).toBeLessThanOrEqual(120);
  });

  it('returns noJourney when nothing runs today or tomorrow and the walk is over 120 min', () => {
    const p = plan(net, nearA, { kind: 'pin', name: 'Far', coordinates: [-0.37, 39.7] }, at(3, 0, 30));
    expect(p.status).toBe('noJourney');
    expect(p.journeys).toEqual([]);
    expect(p.reason).toMatchObject({ kind: 'noStopNear', name: 'Gamma' });
    expect(p.reason.metres).toBeGreaterThan(5000);
  });

  it('names a regional-only Renfe station, and gives no reason when stops are near', () => {
    const renfe = {
      calendar,
      // R-only trip: dropped (ADR-0022), so R1 is served by no one; 4000 m from Alfa, inside the 5 km reach
      lines: [{ line: 'C9', patterns: [{ h: 'R', s: '900 901', o: '0 10' }], starts: { S: { 0: [600] } }, numbers: { S: { 0: ['R35001'] } } }],
      places: { 900: { name: 'Regional', coordinates: [-0.37, 39.424] }, 901: { name: 'Regional2', coordinates: [-0.37, 39.4] } },
    };
    const rnet = buildNetwork({ metro, renfe });
    const p = plan(rnet, { kind: 'pin', name: 'P', coordinates: [-0.37, 39.4241] }, { kind: 'pin', name: 'Q', coordinates: [-0.37, 39.54] }, at(3, 0, 30));
    expect(rnet.isRegionalOnly(rnet.stops.findIndex((s) => s.id === '900'))).toBe(true);
    expect(p).toMatchObject({ status: 'noJourney', reason: { kind: 'regionalOnly' } });
    // A stop well within reach at both ends, only the day has no service: no reason
    const q = plan(net, nearA, { kind: 'pin', name: 'Z', coordinates: [-0.37, 39.5002] }, at(3, 0, 30));
    expect(q.reason).toBeUndefined();
    // A Cercanías stop 300 m from the regional-only one: the end is not "regional only" (#248 review)
    const mixed = buildNetwork({ metro, renfe: { ...renfe,
      lines: [...renfe.lines, { line: 'C1', patterns: [{ h: 'C', s: '902 901', o: '0 10' }], starts: { S: { 0: [600] } }, numbers: { S: { 0: ['23001'] } } }],
      places: { ...renfe.places, 902: { name: 'Cercanias', coordinates: [-0.37, 39.4268] } } } });
    const m = plan(mixed, { kind: 'pin', name: 'P', coordinates: [-0.37, 39.4241] }, { kind: 'pin', name: 'Q', coordinates: [-0.37, 39.54] }, at(3, 0, 30));
    expect(m.reason?.kind).not.toBe('regionalOnly');
  });

  it('Joaquín Sorolla (all-trains, no lines) is no planner stop and no place near it is regional-only (#268)', async () => {
    const { default: stations } = await import('../../data/renfe/stations.json');
    const sorolla = stations.find((s) => s.id === 'renfe:03216');
    // loadRenfe's shape: every station is a place, but only stops a pattern calls become planner stops
    const places = Object.fromEntries(stations.map((s) => [s.id.slice(6), { name: s.name, coordinates: [s.lon, s.lat] }]));
    const renfe = { calendar, lines: [{ line: 'C1', patterns: [{ h: 'N', s: '65000 64200', o: '0 10' }], starts: { S: { 0: [600] } }, numbers: { S: { 0: ['23001'] } } }], places };
    const rnet = buildNetwork({ metro, renfe });
    expect(rnet.stops.some((s) => s.id === '03216')).toBe(false);
    expect(rnet.near([sorolla.lon, sorolla.lat], 300)).toEqual([]);
    const p = plan(rnet, { kind: 'pin', name: 'P', coordinates: [sorolla.lon, sorolla.lat] }, { kind: 'pin', name: 'Q', coordinates: [-0.37, 39.54] }, at(3, 0, 30));
    expect(p.reason?.kind).not.toBe('regionalOnly');
    expect(p.journeys.flatMap((j) => j.legs).some((l) => l.from?.id === '03216' || l.to?.id === '03216')).toBe(false);
  });

  it('drops ride Journeys arriving more than the cut-off after the best, never the best', () => {
    const rides = (pl) => pl.journeys.filter((j) => j.legs.some((l) => l.type === 'ride')); // the walk is always kept
    const p = plan(net, nearA, nearC, at(8, 55));
    const best = Math.min(...rides(p).map((j) => j.arriveMin));
    for (const j of rides(p)) expect(j.arriveMin - best).toBeLessThanOrEqual(MAX_LATER_THAN_BEST_MIN);
    // 25:10 train is far later than the 9:00 one: it must not appear.
    const late = rides(plan(net, nearA, nearC, at(9, 31)));
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((j) => j.arriveMin - Math.min(...late.map((x) => x.arriveMin)) <= MAX_LATER_THAN_BEST_MIN)).toBe(true);
  });

  it('always lists the walking Journey', () => {
    const p = plan(net, nearA, nearC, at(8, 55));
    expect(p.status).toBe('ok');
    expect(p.journeys.filter((j) => j.legs.every((l) => l.type === 'walk'))).toHaveLength(1);
  });
});

describe('boarding the same trip further along (no backtracking)', () => {
  // Metro A(9:00) > B(9:05) > C(9:10). Bus P (near C, 9:20) > Q (near B, 9:25) > R (9:35). Both transfers catch the 9:20 bus.
  const m = { calendar, lines: [{ line: '5', patterns: [metroPat], starts: { S: { 0: [540] } } }], places: metro.places };
  const b = {
    calendar,
    lines: [{ line: '16', patterns: [{ h: 'R', s: '200 201 202', o: '0 5 15' }], starts: { S: { 0: [560] } } }],
    places: { 200: { name: 'Pnear C', coordinates: [-0.372, 39.5] }, 201: { name: 'Qnear B', coordinates: [-0.372, 39.48] }, 202: { name: 'Rfar', coordinates: [-0.4, 39.48] } },
  };
  const n2 = buildNetwork({ metro: m, bus: b });
  it('gets off the Metro where the bus passes instead of riding on and coming back by bus', () => {
    const p = plan(n2, nearA, { kind: 'busStop', id: '202', name: 'Rfar', coordinates: [-0.4, 39.4802] }, at(8, 50));
    const j = p.journeys.find((x) => x.id !== 'w');
    const rides = j.legs.filter((l) => l.type === 'ride');
    expect(rides[0].to.name).toBe('Beta'); // off at B, not C
    expect(rides[1].from.name).toBe('Qnear B'); // boards the same bus at Q
  });
});

describe('walk exactMin', () => {
  it('every walk leg carries the unrounded minutes; leg.minutes stays the rounded catch time', () => {
    const j = plan(net, nearBusX, nearC, at(8, 55)).journeys[0];
    j.legs.filter((l) => l.type === 'walk').forEach((l) => {
      expect(l.exactMin).toBeCloseTo(l.metres / 1.25 / 60 + l.platformMin, 6);
      expect(l.minutes).toBe(Math.ceil(l.metres / 1.25 / 60) + l.platformMin);
    });
  });
});

// Bus-only fixture. Origin O, destination pin P ~6 km east. Stops (id): M1 300 and M2 301 (line M), L1 302, L2 303 and
// D 304 (line L), L3 305 and D2 306 (line L the other way). L2 sits 333 m from O, L1 690 m, M1 22 m, L3 100 m.
describe('access stops and backtracking rides', () => {
  const O = { kind: 'user', name: 'You', coordinates: [-0.37, 39.46] };
  const P = { kind: 'pin', name: 'Pin', coordinates: [-0.3, 39.4601] };
  const places = {
    300: { name: 'M1', coordinates: [-0.37, 39.4598] }, 301: { name: 'M2', coordinates: [-0.37, 39.4628] },
    302: { name: 'L1', coordinates: [-0.37, 39.4538] }, 303: { name: 'L2', coordinates: [-0.37, 39.463] },
    304: { name: 'D', coordinates: [-0.3, 39.46] }, 305: { name: 'L3', coordinates: [-0.3705, 39.459] }, 306: { name: 'D2', coordinates: [-0.3, 39.46] },
  };
  const mLine = { line: 'M', patterns: [{ h: 'M2', s: '300 301', o: '0 4' }], starts: { S: { 0: [540] } } }; // 9:00
  const lFwd = { h: 'D', s: '302 303 304', o: '0 3 10' };
  const lRev = { h: 'D2', s: '305 303 302 306', o: '0 2 4 6' };
  const lLine = (patterns, starts) => ({ line: 'L', patterns, starts: { S: starts } });
  const netOf = (lines, extra = {}) => buildNetwork({ bus: { calendar, lines, places }, ...extra });
  const rideLines = (p) => p.journeys.map((j) => j.legs.filter((l) => l.type === 'ride').map((l) => l.lines[0]).join('>')).filter(Boolean);
  const byRides = (p, lines) => p.journeys.find((j) => j.legs.filter((l) => l.type === 'ride').map((l) => l.lines[0]).join('>') === lines);
  const idx = (n, id) => n.stops.findIndex((s) => s.key === `bus:${id}`);
  const fwdTrips = { 0: [542, 18] }; // L1 at 9:02 (L2 9:05, D 9:12) and 9:20

  it('bus M to L2 then L is dropped when walking to L2 and taking L arrives no later', () => {
    const n = netOf([mLine, lLine([lFwd], fwdTrips)]);
    expect(rideLines(plan(n, O, P, at(8, 55)))).toEqual(['L']);
  });

  it('keeps it when walking to L2 is too long to catch that bus (the later L from L1 arrives later)', () => {
    const n = netOf([mLine, lLine([lFwd], fwdTrips)]);
    const p = plan(n, O, P, at(8, 55), { walks: { access: new Map([[idx(n, 303), 1500]]) } });
    expect(rideLines(p)).toContain('M>L');
    expect(byRides(p, 'M>L').arriveMin).toBeLessThan(byRides(p, 'L').arriveMin);
  });

  it('keeps it when the other way of line L is the one within reach', () => {
    const n = netOf([mLine, lLine([lFwd, lRev], { 0: [542, 18], 1: [540] })]);
    const p = plan(n, O, P, at(8, 55), { walks: { access: new Map([[idx(n, 303), 1500]]) } });
    expect(rideLines(p)).toContain('M>L');
    expect(byRides(p, 'L').arriveMin).toBeLessThan(byRides(p, 'M>L').arriveMin); // the reverse pattern from L3 is earlier but runs the other way
  });

  it('seeds an access stop beyond the nearest 12 when it is the nearest boarding of a route', () => {
    // 14 stops of line A within 460 m; line B boards only at B1, 666 m away (rank 15) and reaches the Destination.
    const aStops = Array.from({ length: 14 }, (_, i) => 400 + i);
    const ps = Object.fromEntries(aStops.map((id, i) => [id, { name: `A${i}`, coordinates: [-0.37, 39.4603 + i * 0.0003] }]));
    ps[500] = { name: 'B1', coordinates: [-0.37, 39.454] };
    ps[501] = { name: 'B2', coordinates: [-0.3, 39.46] };
    const n = buildNetwork({ bus: { calendar, places: ps, lines: [
      { line: 'A', patterns: [{ h: 'A', s: aStops.join(' '), o: aStops.map((_, i) => i).join(' ') }], starts: { S: { 0: [540] } } },
      { line: 'B', patterns: [{ h: 'B', s: '500 501', o: '0 10' }], starts: { S: { 0: [560] } } },
    ] } });
    expect(rideLines(plan(n, O, P, at(8, 55)))).toContain('B');
  });

  it('uses the given walking metres instead of straight x 1.3, and the transfer table', () => {
    const n = netOf([mLine, lLine([lFwd], fwdTrips)], { transfers: { 'bus:301': { 'bus:303': 40 } } });
    const p = plan(n, O, P, at(8, 55), { walks: { access: new Map([[idx(n, 303), 1500], [idx(n, 300), 123]]), egress: new Map([[idx(n, 304), 321]]), direct: 5000 } });
    expect(byRides(p, 'M>L').legs.filter((l) => l.type === 'walk').map((l) => l.metres)).toEqual([123, 40, 321]);
    expect(p.journeys.find((x) => x.id === 'w').legs[0].metres).toBe(5000);
    const fallback = plan(netOf([mLine, lLine([lFwd], fwdTrips)]), O, P, at(8, 55));
    expect(fallback.journeys.find((x) => x.id === 'w').legs[0].metres).toBeGreaterThan(5000);
  });
});

describe('overlapping calendars', () => {
  // EMT lists line 9 under two calendars; the second one has a variant that calls at 102 on the way.
  const twice = { feedEnd: '20261231', dates: { 20261128: ['S', 'S2'] } };
  const netWith = (patterns, starts) => buildNetwork({
    metro,
    bus: { calendar: twice, lines: [{ line: '9', patterns, starts }], places: { ...bus.places, 102: { name: 'Via', coordinates: [-0.376, 39.47] }, 103: { name: 'After', coordinates: [-0.372, 39.49] }, 99: { name: 'First', coordinates: [-0.39, 39.45] } } },
  });
  const plain = { h: 'Y', s: '100 101', o: '0 15' };
  const legOf = (n) => plan(n, nearBusX, nearC, at(8, 55)).journeys.flatMap((j) => j.legs).find((l) => l.mode === 'bus');
  const times = (n) => legOf(n).departures.map((d) => d.atMin);

  it('keeps real departures of one line and headsign a minute apart', () => {
    expect(times(netWith([plain], { S: { 0: [540, 1, 29, 1] } }))).toEqual([540, 541, 570, 571]);
  });

  it('lists a trip of two calendars once, before the cap: four different departures', () => {
    const s = [540, 10, 10, 10];
    expect(times(netWith([plain], { S: { 0: s }, S2: { 0: s } }))).toEqual([540, 550, 560, 570]);
  });

  it('listEnds: exactly four departures left in the day end the list, a fifth one cuts it (#331)', () => {
    expect(legOf(netWith([plain], { S: { 0: [540, 10, 10, 10] } })).listEnds).toBe(true);
    expect(legOf(netWith([plain], { S: { 0: [540, 10, 10, 10, 10] } })).listEnds).toBe(false);
  });

  it('lists it once when the second calendar starts the trip at another first stop (L6, L60)', () => {
    const [a, b] = [{ h: 'Y', s: '99 100 101', o: '0 10 25' }, { h: 'Y', s: '98 100 101', o: '0 10 25' }];
    expect(times(netWith([a, b], { S: { 0: [530, 30] }, S2: { 1: [530, 30] } }))).toEqual([540, 570]);
  });

  it('keeps two trips of one calendar that start together at different stops', () => {
    const [a, b] = [{ h: 'Y', s: '99 100 101', o: '0 10 25' }, { h: 'Y', s: '102 100 101', o: '0 12 27' }];
    expect(times(netWith([a, b], { S: { 0: [530], 1: [530] } }))).toEqual([540, 542]);
  });

  it('lists it once when the variants reach the stop a minute apart', () => {
    const [a, b] = [{ h: 'Y', s: '99 100 101', o: '0 10 25' }, { h: 'Y', s: '99 102 100 101', o: '0 5 11 26' }];
    const leg = legOf(netWith([a, b], { S: { 0: [530, 30] }, S2: { 1: [530, 30] } }));
    expect(leg.departures.map((d) => d.atMin)).toEqual([540, 570]);
    expect([leg.departMin, leg.departLine, leg.departHeadsign]).toEqual([540, '9', 'Y']);
  });
});

// Bus-only. Origin O, Destination P ~6 km east at stop 900. Every line boards at its own stop, so lines never merge.
// Boarding stop n (n = 1, 2, ...) is 100 m x n from O; the hub is stop 800.
describe('selection and order by score', () => {
  const O = { kind: 'user', name: 'You', coordinates: [-0.37, 39.46] };
  const P = { kind: 'pin', name: 'Pin', coordinates: [-0.3, 39.4601] };
  const places = { 800: { name: 'Hub', coordinates: [-0.34, 39.46] }, 810: { name: 'Hub 2', coordinates: [-0.32, 39.46] }, 900: { name: 'End', coordinates: [-0.3, 39.46] } };
  for (let n = 1; n <= 8; n += 1) places[n] = { name: `S${n}`, coordinates: [-0.37, 39.46 - n * 0.0009] };
  const line = (id, stops, depart, minutes) => ({ line: id, patterns: [{ h: id, s: stops, o: `0 ${minutes}` }], starts: { S: { 0: [depart] } } });
  const direct = (id, n, depart, arrive) => line(id, `${n} 900`, depart, arrive - depart);
  const planOf = (lines, extra) => plan(buildNetwork({ bus: { calendar, lines, places }, ...extra }), O, P, at(8, 55)); // 8:55 = 535
  const rides = (j) => j.legs.filter((l) => l.type === 'ride');
  const chains = (p) => p.journeys.filter((j) => rides(j).length).map((j) => rides(j).map((l) => l.lines[0]).join('>'));

  it('puts a direct ride above a Transfer that arrives 4 min sooner, not above one 6 min sooner', () => {
    const transfer = [line('A', '1 800', 545, 10), line('B', '800 900', 557, 13)]; // 9:30, slack 2
    expect(chains(planOf([...transfer, direct('D', 1, 545, 574)]))).toEqual(['D', 'A>B']);
    expect(chains(planOf([...transfer, direct('D', 1, 545, 576)]))).toEqual(['A>B', 'D']);
  });

  it('always lists the best direct ride, however low its score ranks it', () => {
    const feeders = [1, 2, 3, 4, 5, 6].map((n) => line(`A${n}`, `${n} 800`, 550, 10));
    const p = planOf([...feeders, line('Z', '800 900', 562, 8), direct('D', 1, 545, 589)]);
    expect(chains(p)).toHaveLength(5);
    expect(chains(p).at(-1)).toBe('D');
  });

  it('always lists the earliest arrival, however low its score ranks it', () => {
    const directs = [6, 5, 4, 3, 2, 1].map((n, i) => direct(`D${n}`, n, 550, 571 + i)); // later, but less walking
    const p = planOf([line('F', '1 800', 540, 10), line('G', '800 810', 550, 9), line('H', '810 900', 559, 9), ...directs]);
    expect(chains(p)).toHaveLength(5);
    expect(chains(p).at(-1)).toBe('F>G>H');
  });

  it('counts the 20 min cut-off from the earliest arrival, not from the top row', () => {
    const lines = [line('A', '1 800', 545, 10), line('B', '800 900', 555, 5), direct('D', 1, 545, 566), direct('E', 2, 545, 581)]; // A>B 9:20
    expect(chains(planOf(lines))).toEqual(['D', 'A>B']);
  });

  it('a spare slot takes a dominated Journey only when its first Lines are new, and bus 5 is not Metro 5', () => {
    const bus5 = direct('5', 1, 545, 576); // dominated by Metro 5
    const railPlaces = { 31: { name: 'M1', coordinates: [-0.37, 39.4601] }, 32: { name: 'M2', coordinates: [-0.3, 39.4601] } };
    const rail = { calendar, lines: [line('5', '31 32', 545, 20)], places: railPlaces };
    expect(chains(planOf([bus5], { metro: rail }))).toEqual(['5', '5']);
    // A>B is dominated by the direct A and starts on the same Line.
    const onA = { line: 'A', patterns: [{ h: 'A', s: '1 800 900', o: '0 10 20' }], starts: { S: { 0: [545] } } };
    expect(chains(planOf([onA, line('B', '800 900', 556, 13)]))).toEqual(['A']);
  });

  it('ranks the walk by score among the rides, and nothing live leaves the order as planned', () => {
    const p = planOf([line('A', '1 800', 545, 10), line('B', '800 900', 557, 13), direct('D', 1, 545, 574), direct('E', 2, 545, 574)]);
    const scores = p.journeys.map(journeyScore);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    expect(p.journeys.filter((j) => j.id === 'w')).toHaveLength(1);
    const live = byScore(p.journeys.map((j) => liveJourney(j, { nowMin: p.plannedAtMin, origin: O })));
    expect(live.map((j) => j.id)).toEqual(p.journeys.map((j) => j.id));
  });

  it('lists walking first when nothing runs now, whatever the scores', () => {
    const none = plan(buildNetwork({ bus: { calendar, lines: [line('D', '1 800', 545, 20)], places } }), O, { ...P, coordinates: [-0.345, 39.46] }, at(3, 0));
    expect(none.status).toBe('noServiceNow');
    expect(none.journeys.map((j) => rides(j).length > 0)).toEqual([false, true]);
  });
});

// 14 stops of line A fill the nearest 12 access stops. Line B calls at B1 (666 m, seeded as its nearest stop) at 9:05, which is
// missed, then at B2 (farther, not seeded) at 9:11, which is caught. Its next vehicle is 20 min behind. Destination P.
describe('direct scan', () => {
  const O = { kind: 'user', name: 'You', coordinates: [-0.37, 39.46] };
  const P = { kind: 'pin', name: 'Pin', coordinates: [-0.3, 39.46] };
  const aStops = Array.from({ length: 14 }, (_, i) => 400 + i);
  const places = {
    ...Object.fromEntries(aStops.map((id, i) => [id, { name: `A${i}`, coordinates: [-0.37, 39.4603 + i * 0.0003] }])),
    500: { name: 'B1', coordinates: [-0.37, 39.454] }, 501: { name: 'B2', coordinates: [-0.37, 39.4532] },
    510: { name: 'E1', coordinates: [-0.3, 39.453] }, 511: { name: 'E2', coordinates: [-0.3, 39.46] },
  };
  const lineA = { line: 'A', patterns: [{ h: 'A', s: aStops.join(' '), o: aStops.map((_, i) => i).join(' ') }], starts: { S: { 0: [540] } } };
  const planOf = (s, o, starts) => plan(buildNetwork({ bus: { calendar, places, lines: [lineA, { line: 'B', patterns: [{ h: 'B', s, o }], starts: { S: { 0: starts } } }] } }), O, P, at(8, 55));
  const rows = (p) => p.journeys.filter((j) => j.id !== 'w').map((j) => { const r = j.legs.find((l) => l.type === 'ride'); return [r.from.id, r.to.id, j.arriveMin]; });

  it('boards at the farther stop that catches the earlier vehicle', () => {
    expect(rows(planOf('500 501 511', '0 6 16', [545, 20]))[0]).toEqual(['501', '511', 561]);
  });

  it('offers both the best score and the earliest arrival of a route', () => {
    // E1 is 780 m from P: 14 min of walking from 9:15 gives 9:29. E2 is at P, 9:30.
    expect(rows(planOf('500 501 510 511', '0 6 10 25', [545, 40]))).toEqual([['501', '511', 570], ['501', '510', 569]]);
  });

  it('finds the last vehicle of the day when only the farther stop still catches it', () => {
    const p = planOf('500 501 511', '0 6 16', [545]);
    expect(p.status).toBe('ok');
    expect(rows(p)).toEqual([['501', '511', 561]]);
  });

  it('offers no Journey that changes at a stop without coordinates (the map and the trip cannot place it)', () => {
    const line = (name, s, at0) => ({ line: name, patterns: [{ h: name, s, o: '0 10' }], starts: { S: { 0: [at0] } } });
    const p = plan(buildNetwork({ bus: { calendar, places, lines: [line('A', '500 999', 550), line('B', '999 511', 565)] } }), O, P, at(8, 55));
    expect(p.journeys.flatMap((j) => j.legs).filter((l) => !l.from.coordinates || !l.to.coordinates)).toEqual([]);
  });

  it('never rides a loop back to its boarding stop', () => {
    const near = plan(buildNetwork({ bus: { calendar, places, lines: [{ line: 'C', patterns: [{ h: 'C', s: '500 511 500', o: '0 10 20' }], starts: { S: { 0: [550] } } }] } }), O, { ...P, coordinates: [-0.37, 39.4505] }, at(8, 55));
    expect(near.journeys.flatMap((j) => j.legs).filter((l) => l.type === 'ride' && l.from.id === l.to.id)).toEqual([]);
  });
});

describe('Transfer point', () => {
  const O = { kind: 'user', name: 'You', coordinates: [-0.37, 39.46] };
  const P = { kind: 'pin', name: 'Pin', coordinates: [-0.3, 39.4601] };
  // 800 and 801, 820 and 821: 215 m apart, a 4 min walk.
  const places = {
    1: { name: 'S1', coordinates: [-0.37, 39.459] }, 800: { name: 'H1', coordinates: [-0.34, 39.46] }, 801: { name: 'H2', coordinates: [-0.3375, 39.46] },
    820: { name: 'H3', coordinates: [-0.32, 39.46] }, 821: { name: 'H4', coordinates: [-0.3175, 39.46] }, 900: { name: 'End', coordinates: [-0.3, 39.46] },
  };
  const line = (id, s, o, depart) => ({ line: id, patterns: [{ h: id, s, o }], starts: { S: { 0: [depart] } } });
  const planOf = (lines) => plan(buildNetwork({ bus: { calendar, lines, places } }), O, P, at(8, 55));
  const rides = (j) => j.legs.filter((l) => l.type === 'ride');
  const ends = (p) => p.journeys.filter((j) => j.id !== 'w').map((j) => rides(j).map((l) => `${l.lines[0]} ${l.from.id}>${l.to.id}`));
  const transferWalks = (p) => p.journeys[0].legs.slice(1, -1).filter((l) => l.type === 'walk');

  it('changes at the shared stop instead of walking on to a later stop of the same vehicle', () => {
    const p = planOf([line('A', '1 800', '0 10', 545), line('B', '800 801 900', '0 5 15', 562)]);
    expect(ends(p)).toEqual([['A 1>800', 'B 800>900']]);
    expect(transferWalks(p)).toEqual([]);
    expect(p.journeys[0].arriveMin).toBe(578); // B is at End at 9:37, then 1 min on foot
  });

  it('rides on to a shared stop further along, on both rides', () => {
    const p = planOf([line('A', '1 800 820', '0 10 20', 545), line('B', '801 820 900', '0 8 18', 560)]);
    expect(ends(p)).toEqual([['A 1>820', 'B 820>900']]);
  });

  it('walks when the shared stop leaves a tight connection that costs more', () => {
    // At 800 no minute is left. At 801, 4 min later on foot, 4 min are left: the walk costs 0.9, the tight connection 2.
    const p = planOf([line('A', '1 800', '0 10', 545), line('B', '800 801 900', '0 8 18', 555)]);
    expect(ends(p)).toEqual([['A 1>800', 'B 801>900']]);
  });

  it('on a tie takes the stop with more slack', () => {
    // Both lines call at 800 and 820 and the walk is 0 at both: B is slower between them, so 820 leaves more time.
    const p = planOf([line('A', '1 800 820', '0 10 20', 545), line('B', '800 820 900', '0 13 23', 558)]);
    expect(ends(p)).toEqual([['A 1>820', 'B 820>900']]);
  });

  it('with three rides moves both ends of the middle one', () => {
    const p = planOf([line('A', '1 800', '0 10', 545), line('M', '800 801 820 821', '0 6 15 25', 565), line('C', '821 900', '0 10', 595)]);
    expect(ends(p)).toEqual([['A 1>800', 'M 800>821', 'C 821>900']]);
    expect(transferWalks(p)).toEqual([]);
  });

  it('counts the platform time of a same-station Metro change', () => {
    // At M2 3 min less the platform leave 1: tight. M2b, 4 min on foot and 2 of platform away, leaves 4 and costs less.
    const metroPlaces = { 1: { name: 'M1', coordinates: [-0.37, 39.459] }, 2: { name: 'M2', coordinates: [-0.34, 39.46] }, 3: { name: 'M2b', coordinates: [-0.3375, 39.46] }, 4: { name: 'M4', coordinates: [-0.3, 39.46] } };
    const lines = [line('1', '1 2', '0 10', 545), line('2', '2 3 4', '0 7 17', 558)];
    const p = plan(buildNetwork({ metro: { calendar, lines, places: metroPlaces } }), O, P, at(8, 55));
    expect(ends(p)).toEqual([['1 1>2', '2 3>4']]);
  });

  it('boards a loop Line on the pass that can be caught', () => {
    // B calls at 800 at 9:13, before A does (9:15), and again at 9:28, then at 801.
    const p = planOf([line('A', '1 800', '0 10', 545), line('B', '800 820 800 801 900', '0 7 15 21 31', 553)]);
    expect(ends(p)).toEqual([['A 1>800', 'B 800>900']]);
    expect(rides(p.journeys[0])[1].departMin).toBe(568);
  });

  // 700/701, 800/801 and 820/821 are the two kerbs of one street, 33 m apart: A runs out along one, B comes back along the other.
  const kerbs = {
    1: places[1], 900: { name: 'End', coordinates: [-0.3, 39.46] },
    700: { name: 'K1 out', coordinates: [-0.35, 39.46] }, 701: { name: 'K1 back', coordinates: [-0.35, 39.4603] },
    800: { name: 'K2 out', coordinates: [-0.34, 39.46] }, 801: { name: 'K2 back', coordinates: [-0.34, 39.4603] }, 820: { name: 'Terminus', coordinates: [-0.33, 39.46] },
  };
  const kerbPlan = (lines, places_ = kerbs) => plan(buildNetwork({ bus: { calendar, lines, places: places_ } }), O, P, at(8, 55));

  it('does not ride past a place to come back along the opposite kerb', () => {
    // The terminus would save the 33 m walk and leave more time, but B passes K2 and K1 again from there.
    const p = kerbPlan([line('A', '1 700 800 820', '0 10 15 20', 545), line('B', '820 801 701 900', '0 10 20 40', 570)]);
    expect(ends(p)).toEqual([['A 1>700', 'B 701>900']]);
  });

  it('whatever the width of the street: the walk across only has to cost less than the ride out and back', () => {
    const wide = (deg) => ({ ...kerbs, 701: { ...kerbs[701], coordinates: [-0.35, 39.46 + deg] }, 801: { ...kerbs[801], coordinates: [-0.34, 39.46 + deg] } });
    const lines = [line('A', '1 700 800 820', '0 10 15 20', 545), line('B', '820 801 701 900', '0 10 20 40', 570)];
    [0.0012, 0.0018, 0.0026].forEach((deg) => expect(ends(kerbPlan(lines, wide(deg))), `${deg}`).toEqual([['A 1>700', 'B 701>900']])); // 133, 200 and 289 m
  });

  it('counts the wait at the far end: 25 min of slack after a one-stop ride out is still out and back', () => {
    const p = kerbPlan([line('A', '1 700 800', '0 10 11', 545), line('B', '800 701 900', '0 1 21', 581)], { ...kerbs, 800: { name: 'K2', coordinates: [-0.3485, 39.46] } });
    expect(ends(p)).toEqual([['A 1>700', 'B 701>900']]);
  });

  it('still rides to a corner both lines share when cutting it on foot takes as long', () => {
    // A runs east to 800, B north from there to 701: 382 m and 6 min on foot from 700, 7 min aboard.
    const corner = { ...kerbs, 800: { name: 'Corner', coordinates: [-0.3475, 39.46] }, 701: { name: 'North', coordinates: [-0.3475, 39.4618] } };
    const p = kerbPlan([line('A', '1 700 800', '0 10 13', 545), line('B', '800 701 900', '0 2 22', 560)], corner);
    expect(ends(p)).toEqual([['A 1>800', 'B 800>900']]);
  });

  it('adds the Transfer walk to the side of staying aboard', () => {
    // Across at 700: 405 m, 6 min + 1.35. Aboard to 800, 110 m on foot to 802 and B back: 7 min + 0.37. Without the walk the ride would win.
    const near = { ...kerbs, 800: { name: 'K2', coordinates: [-0.3475, 39.46] }, 802: { name: 'K2 back', coordinates: [-0.3475, 39.46076] }, 701: { name: 'Back', coordinates: [-0.35, 39.4628] } };
    const p = kerbPlan([line('A', '1 700 800', '0 10 12', 545), line('B', '802 701 900', '0 2 22', 560)], near);
    expect(ends(p)[0][0]).toBe('A 1>700');
  });

  it('settles the second Transfer from where the first one left the middle ride', () => {
    // M is first boarded at 801; moved back to 800, it can be left at 805, which comes before 801.
    const extra = { ...places, 801: { name: 'H2', coordinates: [-0.34, 39.4625] }, 805: { name: 'H5', coordinates: [-0.334, 39.46] } };
    const lines = [line('A', '1 800', '0 10', 545), line('M', '800 805 801 820', '0 3 7 15', 565), line('C', '805 821 900', '0 10 20', 590)];
    expect(ends(plan(buildNetwork({ bus: { calendar, lines, places: extra } }), O, P, at(8, 55)))).toEqual([['A 1>800', 'M 800>805', 'C 805>900']]);
  });

  // Small random networks full of loop Lines, checked against the rules from scratch.
  it('keeps every ride in trip order and takes the cheapest valid pair, on random networks with loops', () => {
    let seed = 184;
    const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * n); };
    const seen = { two: 0, three: 0, loops: 0, asFound: 0 };
    const straight = (a, b) => getDistance(a.coordinates, b.coordinates);
    for (let n = 0; n < 4000; n += 1) {
      // Every other network is dense: many walks, and the search's own pair can ride out and back. It must stay, and nothing may fail.
      const dense = n % 2 === 1;
      const [count, step] = dense ? [40, 4] : [16, 1];
      const ps = {};
      for (let i = 1; i <= count; i += 1) ps[i] = { name: `S${i}`, coordinates: [-0.37 + Math.floor((i - 1) / 2) * (dense ? 0.0037 : 0.01) + rnd(3) * 0.001, 39.46 + (i % 2) * 0.0005] }; // each odd and even pair: two kerbs or the two ends of a short street
      const lines = Array.from({ length: 7 }, (_, l) => {
        const first = 1 + rnd(count - 4);
        const stops = Array.from({ length: 4 + rnd(4) }, (_x, i) => Math.min(count, Math.max(1, first + i * step + rnd(2 * step + 1) - step))).filter((x, i, a) => x !== a[i - 1]);
        if (rnd(2)) stops.push(stops[0] === stops.at(-1) ? stops[1] : stops[0], 1 + rnd(count)); // passes its first stop again
        const route = stops.filter((x, i, a) => x !== a[i - 1]);
        let t = 0;
        const offsets = route.map((_x, i) => { if (i) t += 1 + rnd(6); return t; });
        return { id: `L${l}`, route, offsets, start: 540 + rnd(30) };
      });
      const p = plan(buildNetwork({ bus: { calendar, places: ps, lines: lines.map((l) => line(l.id, l.route.join(' '), l.offsets.join(' '), l.start)) } }), O, P, at(8, 55));
      // One vehicle per line, and the departure line names it.
      const spanOf = (leg) => {
        const { route, offsets, start } = lines.find((l) => l.id === leg.departLine);
        const i = offsets.findIndex((o, k) => start + o === leg.departMin && route[k] === Number(leg.from.id));
        return { route, when: offsets.map((o) => start + o), i, k: i + leg.stopIds.length - 1 };
      };
      for (const j of p.journeys.filter((x) => x.id !== 'w')) {
        const rs = rides(j);
        rs.forEach((leg) => {
          const { route, when, i, k } = spanOf(leg);
          expect(i).toBeGreaterThanOrEqual(0);
          expect(leg.stopIds.map(Number)).toEqual(route.slice(i, k + 1));
          expect(when[k]).toBe(leg.arriveMin);
          expect(leg.from.id).not.toBe(leg.to.id);
          if (new Set(route).size < route.length) seen.loops += 1;
        });
        j.legs.forEach((leg, i) => {
          if (leg.type === 'walk' || i === 0) return;
          const w = j.legs[i - 1].type === 'walk' ? j.legs[i - 1] : null;
          const prev = w ? j.legs[i - 2] : j.legs[i - 1];
          if (!prev) return;
          expect(w ? w.from.id : leg.from.id).toBe(prev.to.id);
          expect(leg.departMin).toBeGreaterThanOrEqual(prev.arriveMin + (w ? w.minutes : 0));
        });
        // Riding past p and back to q costs more than walking from p to q in time for the same vehicle.
        const onFoot = (x, y) => { const d = straight(ps[x], ps[y]); return x === y ? 0 : d <= 400 ? Math.round(d * 1.3) : Infinity; };
        const outAndBack = (from, to, stay) => from.some(([x, t]) => to.some(([y, u]) => {
          const m = onFoot(Number(x), Number(y));
          return t + Math.ceil(m / 75) <= u && Math.ceil(m / 75) + m / 300 < u - t + stay / 300;
        }));
        const callsOf = (leg) => leg.stopIds.map((id, i) => [id, leg.departMin + leg.stopOffsets[i]]);
        const walkedBetween = (early, late) => j.legs.slice(j.legs.indexOf(early), j.legs.indexOf(late)).reduce((sum, l) => sum + (l.type === 'walk' ? l.metres : 0), 0);
        rs.forEach((late, y) => rs.slice(0, y).forEach((early) => {
          if (!dense && outAndBack(callsOf(early).slice(0, -1), callsOf(late).slice(1), walkedBetween(early, late))) seen.asFound += 1;
        }));
        if (rs.length === 3) seen.three += 1;
        if (rs.length !== 2) continue;
        seen.two += 1;
        const [a, b] = rs.map(spanOf);
        const span = (v, i, k) => v.route.slice(i, k + 1).map((id, n2) => [id, v.when[i + n2]]);
        const back = (x, y) => outAndBack(span(a, a.i, x - 1), span(b, y + 1, b.k), onFoot(a.route[x], b.route[y]));
        const cost = (x, y, checked = true) => { // null: not possible
          if (a.route[x] === a.route[a.i] || b.route[y] === b.route[b.k]) return null;
          const [from, to] = [ps[a.route[x]], ps[b.route[y]]];
          const same = a.route[x] === b.route[y];
          const d = straight(from, to);
          if (!same && d > 400) return null;
          if (checked && back(x, y)) return null;
          const metres = same ? 0 : Math.round(d * 1.3);
          const slack = b.when[y] - a.when[x] - Math.ceil(metres / 75);
          return slack < 0 ? null : { c: metres / 300 + 2 * Math.min(1, Math.max(0, 2 - slack)), slack };
        };
        const mine = cost(a.k, b.i, false);
        if (!dense) expect(back(a.k, b.i)).toBe(false);
        for (let x = a.i + 1; x < a.route.length; x += 1) for (let y = 0; y < b.k; y += 1) {
          const o = cost(x, y);
          if (o) expect(o.c > mine.c - 1e-9 && (o.c > mine.c + 1e-9 || o.slack <= mine.slack)).toBe(true);
        }
      }
    }
    expect(seen.asFound, 'no listed Journey rides out and back').toBe(0);
    expect(Math.min(seen.two, seen.three, seen.loops)).toBeGreaterThan(20); // the networks do exercise the rules
  });
});

// Renfe (#241): Metro A > B > C, then a walk of ~200 m to Renfe stop 900, C1 to 901. Numbers per trip; R-tagged is regional only.
describe('Renfe Ride Leg', () => {
  const r = {
    calendar,
    lines: [{
      line: 'C1', patterns: [{ h: 'Gandia', s: '900 901', o: '0 20' }],
      starts: { S: { 0: [560, 20, 30] } }, // 9:20, 9:40 (regional only), 10:10
      numbers: { S: { 0: ['30716|14016', 'R14100', '41234'] } },
    }],
    places: { 900: { name: 'Nord', coordinates: [-0.37, 39.5018] }, 901: { name: 'Gandia', coordinates: [-0.3, 39.56] } },
  };
  const renfeNet = buildNetwork({ metro, bus, renfe: r });
  const toGandia = { kind: 'pin', name: 'Pin', coordinates: [-0.3, 39.5602] };
  const journey = () => plan(renfeNet, nearA, toGandia, at(8, 55)).journeys.find((j) => j.legs.some((l) => l.mode === 'renfe'));

  it('rides Metro, walks to the Renfe station and rides C1 with its train numbers', () => {
    const j = journey();
    expect(j.legs.map((l) => (l.type === 'walk' ? 'walk' : l.mode))).toEqual(['walk', 'metro', 'walk', 'renfe', 'walk']);
    const [, , transfer, ride] = j.legs;
    expect(transfer.platformMin).toBe(2);
    expect(transfer.to).toMatchObject({ kind: 'station', id: '900', network: 'renfe' });
    expect(ride.lines).toEqual(['C1']);
    expect(ride.from).toMatchObject({ kind: 'station', id: '900', network: 'renfe' });
  });

  it('never offers regional-only trips, and keeps merged twins', () => {
    const ride = journey().legs.find((l) => l.mode === 'renfe');
    expect(ride.departures.map((d) => [d.atMin, d.number])).toEqual([[560, '30716'], [610, '41234']]);
  });

  it('plans around a Cancelled Train of today, by any of its numbers (#288)', () => {
    const j = plan(renfeNet, nearA, toGandia, at(8, 55), { cancelled: new Set(['14016']) }).journeys.find((x) => x.legs.some((l) => l.mode === 'renfe'));
    expect(j.legs.find((l) => l.mode === 'renfe').departures.map((d) => [d.atMin, d.number, d.cancelled])).toEqual([[560, '30716', true], [610, '41234', undefined]]); // still listed, so the change is explained
    expect(j.legs.find((l) => l.mode === 'renfe').departMin).toBe(610);
  });

  it('lists a cancelled train whose pattern has no other train today, and not one that left before the user is there (#288)', () => {
    const alone = structuredClone(r);
    alone.lines[0].patterns.push({ h: 'Gandia', s: '900 901', o: '0 25' });
    alone.lines[0].starts.S[1] = [570, -60];
    alone.lines[0].numbers.S[1] = ['50001', '50002'];
    const ride = plan(buildNetwork({ metro, bus, renfe: alone }), nearA, toGandia, at(8, 55), { cancelled: new Set(['50001', '50002']) }).journeys.flatMap((x) => x.legs).find((l) => l.mode === 'renfe');
    expect(ride.departures.map((d) => [d.number, d.cancelled])).toEqual([['30716', undefined], ['50001', true], ['41234', undefined]]);
  });

  it('a cancelled number does not touch tomorrow\'s trains of the same number (#288)', () => {
    const p = plan(renfeNet, nearA, toGandia, at(8, 55, 27), { cancelled: new Set(['30716', '41234']) });
    const numbers = p.journeys.flatMap((x) => x.legs).filter((l) => l.mode === 'renfe').flatMap((l) => l.departures.map((d) => d.number));
    expect(p.serviceDate).toBe('2026-11-28'); // every train of the 27th is cancelled, so the plan falls to tomorrow
    expect(numbers).toContain('30716');
  });
});
