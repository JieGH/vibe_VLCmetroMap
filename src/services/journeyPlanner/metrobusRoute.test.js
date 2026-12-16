import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildNetwork } from './buildNetwork';
import { plan } from './plan';

// The MetroBus modules the planner loads lazily (#206), counted to prove the flag gates them.
const loaded = vi.hoisted(() => ({ timetable: vi.fn(async () => ({ calendar: { feedEnd: '20261231', dates: {} }, lines: [] })), stops: vi.fn(), data: vi.fn() }));
vi.mock('../stationTimetableData', async (orig) => ({ ...(await orig()), loadMetrobusTimetable: loaded.timetable }));
vi.mock('../../data/metrobus/stops.json', () => { loaded.stops(); return { default: [] }; });
vi.mock('../../data/metrobusData', () => { loaded.data(); return { findSharedStops: () => new Set() }; });

// EMT bus 9 runs X(100) > Y(101). MetroBus 150 runs Y'(101, a Shared Stop: same code, same place) > Z(200).
// MetroBus 160 and EMT bus 9 both run X > W(300): the separate-legs test.
const day = { '20261128': ['S'] };
const emtCal = { feedEnd: '20261231', dates: day };
const mbCal = { feedEnd: '20261221', dates: day, weekdays: { 6: ['S'] } };
const emt = {
  calendar: emtCal,
  lines: [{ line: '9', patterns: [{ h: 'Y', s: '100 101', o: '0 10' }, { h: 'W', s: '100 300', o: '0 10' }], starts: { S: { 0: [540], 1: [540] } } }],
  places: { 100: { name: 'Xenon', coordinates: [-0.38, 39.46] }, 101: { name: 'Ypsilon', coordinates: [-0.38, 39.48] }, 300: { name: 'Omega', coordinates: [-0.37, 39.5] } },
};
const metrobus = {
  calendar: mbCal,
  shared: new Set(['101']),
  lines: [
    { line: '150', patterns: [{ h: 'Z', s: '101 200', o: '0 15' }], starts: { S: { 0: [552] } } },
    { line: '160', patterns: [{ h: 'W', s: '100 300', o: '0 8' }], starts: { S: { 0: [545] } } },
    { line: '170', patterns: [{ h: 'Y', s: '300 101', o: '0 8' }], starts: { S: { 0: [560] } } },
  ],
  places: {
    101: { name: 'Ypsilon', coordinates: [-0.38, 39.48] }, 200: { name: 'Town', coordinates: [-0.4, 39.52] },
    100: { name: 'Xenon', coordinates: [-0.38, 39.46] }, 300: { name: 'Omega', coordinates: [-0.37, 39.5] },
  },
};
const net = buildNetwork({ bus: emt, metrobus });
const at = (h, m, d = 28) => new Date(2026, 10, d, h, m);
const near = (lng, lat) => ({ kind: 'user', name: 'You', coordinates: [lng, lat + 0.0002] });
const rides = (j) => j.legs.filter((l) => l.type === 'ride');

describe('MetroBus in the planner', () => {
  it('routes a trip only MetroBus serves', () => {
    const p = plan(net, near(-0.38, 39.48), near(-0.4, 39.52), at(8, 55));
    expect(p.status).toBe('ok');
    const j = p.journeys.find((x) => rides(x).length);
    expect(rides(j).map((l) => [l.mode, l.lines])).toEqual([['metrobus', ['150']]]);
    expect(j.id).toContain('metrobus:150:101>200');
  });

  it('changes buses at a Shared Stop with no walk', () => {
    const p = plan(net, near(-0.38, 39.46), near(-0.4, 39.52), at(8, 55));
    const j = p.journeys.find((x) => rides(x).length === 2);
    expect(rides(j).map((l) => l.mode)).toEqual(['bus', 'metrobus']);
    expect(j.transfers).toBe(1);
    expect(j.legs.map((l) => l.type)).toEqual(['walk', 'ride', 'ride', 'walk']);
    expect(rides(j)[1].arriveMin).toBe(552 + 15);
  });

  it('keeps an EMT line and a MetroBus line between the same stops as separate Ride Legs', () => {
    const p = plan(net, near(-0.38, 39.46), near(-0.37, 39.5), at(8, 55));
    const modes = p.journeys.filter((j) => rides(j).length === 1).map((j) => rides(j)[0]);
    expect(modes.map((l) => [l.mode, l.lines]).sort()).toEqual([['bus', ['9']], ['metrobus', ['160']]]);
  });

  it('uses the MetroBus weekday services after the build week', () => {
    // 2026-12-26 is a Saturday (weekday 6): not in dates, so weekdays[6] applies.
    const p = plan(net, near(-0.38, 39.48), near(-0.4, 39.52), new Date(2026, 11, 26, 8, 55));
    expect(rides(p.journeys.find((x) => rides(x).length))[0].mode).toBe('metrobus');
  });

  it('adds no MetroBus stops or calendar when the mode is not given (flag off)', () => {
    const off = buildNetwork({ bus: emt });
    expect(off.stops.some((s) => s.mode === 'metrobus')).toBe(false);
    expect(off.calendars.metrobus).toBeUndefined();
    const p = plan(off, near(-0.38, 39.48), near(-0.4, 39.52), at(8, 55));
    expect(p.journeys.every((j) => !rides(j).length)).toBe(true);
  });
});

describe('flag off (#206 acceptance)', () => {
  it('plans a bus trip exactly as a network that never heard of MetroBus, and names no MetroBus ride', () => {
    const from = near(-0.38, 39.46);
    const to = near(-0.38, 39.48);
    const withoutData = plan(buildNetwork({ bus: emt }), from, to, at(8, 55));
    const flagOff = plan(buildNetwork({ bus: emt, metrobus: null }), from, to, at(8, 55));
    expect(rides(withoutData.journeys.find((j) => rides(j).length))[0].mode).toBe('bus');
    expect(flagOff).toEqual(withoutData);
    expect(JSON.stringify(flagOff)).not.toContain('metrobus');
  });
});

describe('Get me here at a MetroBus stop (#207)', () => {
  it('plans to a MetroBus-only stop, and to a Shared Stop by either network', () => {
    const toTown = plan(net, near(-0.38, 39.48), { kind: 'busStop', id: '200', name: 'Town', coordinates: [-0.4, 39.52] }, at(8, 55));
    expect(toTown.status).toBe('ok');
    expect(rides(toTown.journeys.find((x) => rides(x).length))[0].mode).toBe('metrobus');
    const toShared = plan(net, near(-0.38, 39.46), { kind: 'busStop', id: '101', name: 'Ypsilon', coordinates: [-0.38, 39.48] }, at(8, 55));
    expect(toShared.journeys.some((j) => rides(j).some((l) => l.mode === 'bus'))).toBe(true);
    const lastRide = (j) => rides(j).at(-1);
    const toSharedFromOmega = plan(net, near(-0.37, 39.5), { kind: 'busStop', id: '101', name: 'Ypsilon', coordinates: [-0.38, 39.48] }, at(8, 55));
    const byMetrobus = toSharedFromOmega.journeys.find((j) => lastRide(j)?.mode === 'metrobus');
    expect(byMetrobus).toBeDefined(); // the plan ends on a MetroBus ride
    expect(byMetrobus.id).toContain('metrobus:170:300>101'); // alighting at the Shared Stop's MetroBus key
    const fromMb = plan(net, near(-0.38, 39.48), { kind: 'busStop', id: '101', name: 'Ypsilon', coordinates: [-0.38, 39.48] }, at(8, 55));
    expect(fromMb.status).toBe('walkOnly');
  });
});

describe('a walk of 0 m between ordinary stops', () => {
  // Two EMT stops 22 m apart with a walk graph length of 0 m: the transfer still shows its Walk Leg (only a Shared Stop change has none).
  const bus = (line, s, o, start) => ({ line, patterns: [{ h: 'H', s, o }], starts: { S: { 0: [start] } } });
  const twin = buildNetwork({
    bus: {
      calendar: emtCal,
      lines: [bus('9', '100 101', '0 10', 540), bus('8', '102 200', '0 10', 555)],
      places: {
        100: { name: 'Xenon', coordinates: [-0.38, 39.46] }, 101: { name: 'Ypsilon', coordinates: [-0.38, 39.48] },
        102: { name: 'Ypsilon 2', coordinates: [-0.38, 39.4802] }, 200: { name: 'Town', coordinates: [-0.4, 39.52] },
      },
    },
    transfers: { 'bus:101': { 'bus:102': 0 } },
  });

  it('still yields its Walk Leg', () => {
    const j = plan(twin, near(-0.38, 39.46), near(-0.4, 39.52), at(8, 55)).journeys.find((x) => rides(x).length === 2);
    expect(j.legs.map((l) => l.type)).toEqual(['walk', 'ride', 'walk', 'ride', 'walk']);
    expect(j.legs[2].metres).toBe(0);
  });
});

describe('loading the MetroBus network', () => {
  const freshNetwork = async (opts) => { vi.resetModules(); return (await import('./index')).getNetwork(opts); };
  afterEach(() => { vi.clearAllMocks(); delete globalThis.location; });

  it('imports no MetroBus module with the flag off', async () => {
    const n = await freshNetwork();
    expect(n.stops.some((s) => s.mode === 'metrobus')).toBe(false);
    expect([loaded.timetable, loaded.stops, loaded.data].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('imports them with ?metrobusRoute=1, and with the explicit option', async () => {
    globalThis.location = { search: '?metrobusRoute=1' };
    await freshNetwork();
    expect(loaded.timetable).toHaveBeenCalledTimes(1);
    expect(loaded.stops).toHaveBeenCalledTimes(1);
    expect(loaded.data).toHaveBeenCalledTimes(1);
    delete globalThis.location;
    vi.clearAllMocks();
    await freshNetwork({ metrobus: true });
    expect(loaded.timetable).toHaveBeenCalledTimes(1);
  });
});
