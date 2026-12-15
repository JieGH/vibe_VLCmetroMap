import { describe, it, expect } from 'vitest';
import { buildNetwork } from './buildNetwork';
import { plan } from './plan';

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
