import { describe, it, expect } from 'vitest';
import { buildNetwork } from './buildNetwork';
import { plan, MAX_LATER_THAN_BEST_MIN } from './plan';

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
    expect(p.journeys[0].legs.find((l) => l.type === 'ride').departMin).toBe(540);
  });

  it('returns one walking Journey when the Destination is within the walk radius', () => {
    const near = { kind: 'pin', name: 'Pin', coordinates: [-0.37, 39.4622] };
    const p = plan(net, nearA, near, at(9, 0));
    expect(p.status).toBe('walkOnly');
    expect(p.journeys).toHaveLength(1);
    expect(p.journeys[0].legs.map((l) => l.type)).toEqual(['walk']);
  });

  it('returns noJourney when nothing runs today or tomorrow and the walk is too long', () => {
    const p = plan(net, nearA, nearC, at(3, 0, 30));
    expect(p.status).toBe('noJourney');
    expect(p.journeys).toEqual([]);
  });

  it('drops ride Journeys arriving more than the cut-off after the best, never the best', () => {
    const rides = (pl) => pl.journeys.filter((j) => j.legs.some((l) => l.type === 'ride')); // the walk is always kept
    const p = plan(net, nearA, nearC, at(8, 55));
    const best = rides(p)[0].arriveMin;
    for (const j of rides(p)) expect(j.arriveMin - best).toBeLessThanOrEqual(MAX_LATER_THAN_BEST_MIN);
    // 25:10 train is far later than the 9:00 one: it must not appear.
    const late = rides(plan(net, nearA, nearC, at(9, 31)));
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((j) => j.arriveMin - late[0].arriveMin <= MAX_LATER_THAN_BEST_MIN)).toBe(true);
  });

  it('always lists the walking Journey, ranked by arrival among the rides', () => {
    const p = plan(net, nearA, nearC, at(8, 55));
    expect(p.status).toBe('ok');
    expect(p.journeys.filter((j) => j.legs.every((l) => l.type === 'walk'))).toHaveLength(1);
    const arrivals = p.journeys.map((j) => j.arriveMin);
    expect(arrivals).toEqual([...arrivals].sort((a, b) => a - b));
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
  const dupBus = (...starts) => buildNetwork({
    metro,
    bus: { ...bus, lines: starts.map((st) => ({ line: '9', patterns: [{ h: 'Y', s: '100 101', o: '0 15' }], starts: { S: { 0: st } } })) },
  });
  const deps = (n) => plan(n, nearBusX, nearC, at(8, 55)).journeys.flatMap((j) => j.legs).find((l) => l.mode === 'bus').departures;

  it('collapses exact and 1-min duplicates of one line and headsign', () => {
    expect(deps(dupBus([540, 30], [540, 30], [541, 30])).map((d) => d.atMin)).toEqual([540, 570]);
  });

  it('keeps the planned departure of the pair and records its line and headsign', () => {
    const leg = plan(dupBus([540], [541]), nearBusX, nearC, at(8, 55)).journeys.flatMap((j) => j.legs).find((l) => l.mode === 'bus');
    expect([leg.departLine, leg.departHeadsign]).toEqual(['9', 'Y']);
    expect(leg.departures.some((d) => d.atMin === leg.departMin)).toBe(true);
  });
});
