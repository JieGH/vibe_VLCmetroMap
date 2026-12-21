import { describe, it, expect, vi } from 'vitest';
import { estimateBus } from './busPosition';
import samplePlaces from '../../../docs/research/metrobus-samples/route-150-dir0-stops.json';
import { loadBusRoute, pointAt, slice, fixesOnRoute, fixesOfRow } from './busRoute';
import line16 from '../../data/stop-timetables/L16.json';
import line24 from '../../data/stop-timetables/L24.json';
import shapes24 from '../../data/emt-shapes/L24.json';
import emtStops from '../../data/emt_stops.json';

// The 2026-12-10 EMT feed has no pattern that visits a stop twice (the old L24 loop variant is gone), so the loop is built from
// the two real directions of line 24, which join end to end: El Palmar then Pta.de la Mar, on both real shapes.
// 'loop24' exists only inside this file (the two mocks below), every other line reads the real data.
const [palmar, portDeLaMar] = [line24.patterns[1], line24.patterns[0]];
const loop24 = {
  line: 'loop24',
  patterns: [{ h: 'El Palmar', s: [...palmar.s.split(' '), ...portDeLaMar.s.split(' ').slice(1)].join(' '),
    o: [...palmar.o.split(' '), ...portDeLaMar.o.split(' ').slice(1).map((m) => Number(m) + Number(palmar.o.split(' ').at(-1)))].join(' ') }],
  starts: { 0: { 0: [480] } },
};
vi.mock('../stationTimetableData', async (orig) => {
  const real = await orig();
  return { ...real, loadStopTimetable: (lines) => (lines[0] === 'loop24' ? Promise.resolve({ lines: [loop24] }) : real.loadStopTimetable(lines)) };
});
vi.mock('./busShape', async (orig) => {
  const real = await orig();
  const startsAt = (shape, id) => { const [lng, lat] = emtStops.find((x) => x.stopCode === id).coordinates; const [a, b] = shape[0]; return Math.hypot(a - lng, b - lat); };
  return {
    ...real,
    loadBusShapes: (line) => {
      if (line !== 'loop24') return real.loadBusShapes(line);
      const first = shapes24.shapes.toSorted((x, y) => startsAt(x, palmar.s.split(' ')[0]) - startsAt(y, palmar.s.split(' ')[0]));
      return Promise.resolve([first.flat()]);
    },
  };
});

const coordOf = (id) => emtStops.find((s) => s.stopCode === id).coordinates;
// The stops of a pattern from `from` to `to`, as a Ride Leg lists them.
const legOf = (pattern, from, to, nth = 0) => {
  const ids = pattern.s.split(' ');
  const start = ids.indexOf(from, nth ? ids.indexOf(from) + 1 : 0);
  return { stopIds: ids.slice(start, ids.indexOf(to, start) + 1) };
};

// When a pattern's first listed start reaches stop `stopIdx` (minutes of the day).
const atMinOf = (data, index, stopIdx) => Object.values(data.starts).find((per) => per[index])[index][0] + Number(data.patterns[index].o.split(' ')[stopIdx]);

// 0.01 deg of longitude at this latitude is about 860 m: east, a hop north of 11 m, then back west.
const U = { shape: [[0, 39.45], [0.01, 39.45], [0.01, 39.4501], [0, 39.4501]], headsign: 'Vinalesa', anchors: [[0, 0], [1720, 10]], stops: [], boardAlong: 1720 };

describe('pointAt and slice', () => {
  it('walks along the street and clamps to its ends', () => {
    expect(pointAt(U, 0)).toEqual([0, 39.45]);
    expect(pointAt(U, 99999)).toEqual([0, 39.4501]);
    const [lng, lat] = pointAt(U, 430);
    expect(lng).toBeCloseTo(0.005, 3);
    expect(lat).toBeCloseTo(39.45, 5);
  });

  it('cuts the street between two distances, keeping the corners', () => {
    const cut = slice(U, 430, 1000);
    expect(cut[0][0]).toBeCloseTo(0.005, 3);
    expect(cut[1]).toEqual([0.01, 39.45]);
    expect(cut[2]).toEqual([0.01, 39.4501]);
    expect(cut).toHaveLength(4);
  });
});

describe('GPS fixes on the route', () => {
  const between = [0.005, 39.45005]; // 5.5 m from both legs of the U
  const onU = (lonLat) => fixesOnRoute(U, [{ lonLat, trayecto: 'Sant Isidre - Vinalesa', fixTimeMs: 5 }]);

  it('puts a fix on the street, with its time', () => {
    const [hit, back] = onU([0.002, 39.45003]); // nearest pass first; the way back is 8 m away too
    expect(back.along).toBeGreaterThan(1500);
    expect(hit.along).toBeCloseTo(172, -1);
    expect(hit.fixTimeMs).toBe(5);
  });

  it('rejects a fix over 60 m from the street', () => {
    expect(onU([0.005, 39.4509])).toEqual([]);
  });

  it('gives one entry for each pass of the same street', () => {
    const found = onU(between);
    expect(found).toHaveLength(2);
    expect(found.map((c) => Math.round(c.along / 100) * 100).sort((a, b) => a - b)).toEqual([400, 1300]);
  });

  it('is one entry where the street only bends', () => {
    expect(onU([0.0101, 39.45005])).toHaveLength(1);
  });

  it('keeps the fixes of this direction only', () => {
    const gps = [
      { lonLat: between, trayecto: 'Sant Isidre - Vinalesa', fixTimeMs: 5 },
      { lonLat: between, trayecto: 'Vinalesa - Sant Isidre', fixTimeMs: 6 },
      { lonLat: [0.005, 39.4509], trayecto: 'Sant Isidre - Vinalesa', fixTimeMs: 7 },
    ];
    expect(fixesOnRoute(U, gps).map((f) => f.fixTimeMs)).toEqual([5, 5]);
  });
});

describe('loadBusRoute on real data', () => {
  const vinalesa = line16.patterns[1]; // starts 6:04, 4 stops short of the other variants' minutes
  const leg = legOf(vinalesa, '324', '250');

  it('builds line 16 to Vinalesa from the first stop of the pattern', async () => {
    const route = await loadBusRoute(leg, { line: '16', headsign: 'Vinalesa', atMin: 374 }); // 364 + 10 min to the stop
    expect(route).toMatchObject({ line: '16', headsign: 'Vinalesa' });
    expect(route.stops).toHaveLength(25);
    expect(route.stops[0]).toEqual({ id: '2014', along: 0 });
    expect(Math.abs(route.boardAlong - 3451)).toBeLessThan(15); // the research frame was 0.6% longer north-south
    expect(route.stops[10].id).toBe('324');
    expect(route.stops[10].along).toBe(route.boardAlong);
    expect(pointAt(route, 0)[0]).toBeCloseTo(coordOf('2014')[0], 3);
    expect(pointAt(route, route.boardAlong)[1]).toBeCloseTo(coordOf('324')[1], 3);
  });

  it('puts a minute on the first stop of each minute and spreads the rest by distance', async () => {
    const { anchors } = await loadBusRoute(leg, { line: '16', headsign: 'Vinalesa', atMin: 374 });
    // offsets 0 1 1 3 4 6 7 8 9 10 10 11 ...: the second stop of a minute is not an anchor
    const expected = [[0, 0], [307, 1], [1078, 3], [1341, 4], [1880, 6], [2186, 7], [2619, 8], [2825, 9], [3149, 10], [3650, 11]];
    expect(anchors.slice(0, 10).map((a) => a[1])).toEqual(expected.map((a) => a[1]));
    anchors.slice(0, 10).forEach((a, i) => expect(Math.abs(a[0] - expected[i][0])).toBeLessThan(15));
  });

  it('picks the variant whose start times put it nearest the departure', async () => {
    const early = await loadBusRoute(leg, { line: '16', headsign: 'Vinalesa', atMin: 374 }); // pattern 1: 10 min to the stop
    const other = await loadBusRoute(leg, { line: '16', headsign: 'Vinalesa', atMin: 376 }); // pattern 5: 11 min to it
    expect(early.anchors.find((a) => a[0] > 3100 && a[0] < 3200)[1]).toBe(10);
    expect(other.anchors.find((a) => a[0] > 3400 && a[0] < 3480)[1]).toBe(11);
  });

  it('builds the other direction of line 16', async () => {
    const ids = line16.patterns[0].s.split(' ');
    const route = await loadBusRoute({ stopIds: ids.slice(8, 14) }, { line: '16', headsign: 'Poeta Querol', atMin: atMinOf(line16, 0, 8) });
    expect(route.stops.map((s) => s.id)).toEqual(ids);
    expect(route.stops[8].along).toBe(route.boardAlong);
    expect(route.stops.every((s, i, all) => i === 0 || s.along > all[i - 1].along)).toBe(true);
    // offsets end 25 26 26: the last two stops share minute 26, so the end is half a minute after its first stop
    expect(route.anchors.slice(-2).map((a) => a[1])).toEqual([26, 26.5]);
  });

  it('matches the headsign the live feed spells a little differently', async () => {
    expect(await loadBusRoute(leg, { line: '16', headsign: 'VINALESA', atMin: 374 })).not.toBeNull();
  });

  it('is null for the wrong direction, the wrong order, an unknown line or a missing leg', async () => {
    expect(await loadBusRoute(leg, { line: '16', headsign: 'Poeta Querol', atMin: 374 })).toBeNull();
    expect(await loadBusRoute({ stopIds: [...leg.stopIds].reverse() }, { line: '16', headsign: 'Vinalesa', atMin: 374 })).toBeNull();
    expect(await loadBusRoute(leg, { line: 'nope', headsign: 'Vinalesa', atMin: 374 })).toBeNull();
    expect(await loadBusRoute({ stopIds: [] }, { line: '16', headsign: 'Vinalesa' })).toBeNull();
  });
});

describe('a loop: line 24 passes stop 2203 twice', () => {
  const pattern = loop24.patterns[0]; // El Palmar then back, 46 stops, 2203 at 13 and again at 32
  const leg = legOf(pattern, '2203', pattern.s.split(' ')[20]);
  const atMin = atMinOf(loop24, 0, 13);

  it('builds the route and the second visit comes after the first', async () => {
    const route = await loadBusRoute(leg, { line: 'loop24', headsign: 'El Palmar', atMin });
    expect(route).not.toBeNull();
    const visits = route.stops.filter((s) => s.id === '2203');
    expect(visits).toHaveLength(2);
    expect(visits[1].along).toBeGreaterThan(visits[0].along + 1000);
    expect(route.boardAlong).toBe(visits[0].along);
  });

  it('finds both passes of a fix at that stop, one entry for each', async () => {
    const route = await loadBusRoute(leg, { line: 'loop24', headsign: 'El Palmar', atMin });
    const [first, second] = route.stops.filter((s) => s.id === '2203');
    const found = fixesOnRoute(route, [{ lonLat: coordOf('2203'), trayecto: 'Pta.de la Mar - El Palmar', fixTimeMs: 1 }]);
    expect(found.some((f) => Math.abs(f.along - first.along) < 30)).toBe(true);
    expect(found.some((f) => Math.abs(f.along - second.along) < 30)).toBe(true);
  });
});

describe('MetroBus route (#210)', () => {
  const leg = { network: 'metrobus', stopIds: ['760', '4083', '2290'] };
  const load = () => loadBusRoute(leg, { line: '150', headsign: 'València', atMin: 1300 });

  it('builds the route from the MetroBus timetable, stops and snapshot shape', async () => {
    const route = await load();
    expect(route).toMatchObject({ line: '150', headsign: 'València' });
    expect(route.stops.find((s) => s.id === '760').along).toBe(route.boardAlong); // the whole pattern, boarding at 760
  });

  it('places the estimation\'s GPS position on the street, and gives no fix without one', async () => {
    const route = await load();
    const at760 = samplePlaces.stops.find((s) => s.stop_code === '760'); // the saved sample of line 150, direction 0
    const fix = fixesOfRow(route, { seenMs: 5000, lonLat: [at760.stop_lon, at760.stop_lat] });
    expect(fix).toHaveLength(1);
    expect(fix[0]).toMatchObject({ fixTimeMs: 5000 });
    expect(Math.abs(fix[0].along - route.boardAlong)).toBeLessThan(60);
    expect(fixesOfRow(route, { seenMs: 5000 })).toEqual([]);
    expect(fixesOfRow(route, null)).toEqual([]);
  });

  it('without a live row, the timetable puts the bus on the line before the stop', async () => {
    const route = await load();
    const est = estimateBus({ route, departure: { id: 'd', scheduledMs: 3 * 60000 }, nowMs: 0 });
    expect(est.source).toBe('timetable');
    expect(est.along).toBeGreaterThan(0);
    expect(est.along).toBeLessThan(route.boardAlong);
    const [lng, lat] = pointAt(route, est.along);
    const at760 = samplePlaces.stops.find((s) => s.stop_code === '760');
    expect(Math.hypot((lng - at760.stop_lon) * 85000, (lat - at760.stop_lat) * 111000)).toBeLessThan(3000); // on the line, near the stop
  });
});
