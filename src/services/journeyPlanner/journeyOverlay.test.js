import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SAMPLE_JOURNEY_PLAN } from './sampleJourneyPlan';
import { buildJourneyOverlay, legCoords, legColor, EMT_RED, WALK_COLOR, DEST_COLOR, resolveLegShape } from './journeyOverlay';
import { lineColor } from '../../utils/lineColor';
import { routeWalk } from './walkRoute';
import { loadBusShapes, sliceBusShape } from './busShape';
import { sliceMetroTrack, loadLine4Osm } from './metroShape';

vi.mock('./walkRoute', () => ({ routeWalk: vi.fn() }));
vi.mock('./busShape', () => ({ loadBusShapes: vi.fn(), sliceBusShape: vi.fn() }));
vi.mock('./metroShape', () => ({ sliceMetroTrack: vi.fn(), loadLine4Osm: vi.fn(async () => {}) }));

const [metroJ, busJ] = SAMPLE_JOURNEY_PLAN.journeys;
const none = new Map();
const build = (journey, o = {}, shapes = none) => buildJourneyOverlay({ journey, view: 'detail', step: { legIndex: -1, kind: 'walk' }, position: null, ...o }, shapes);

describe('colour', () => {
  it('Metro uses the chosen departure Line, EMT is red', () => {
    expect(legColor(metroJ.legs[1])).toBe(lineColor('7')); // planned departure is line 7
    expect(legColor(busJ.legs[1])).toBe(EMT_RED);
  });
  it('falls back to the first Line without a planned departure', () => {
    expect(legColor({ ...metroJ.legs[1], departMin: -1 })).toBe(lineColor('5'));
  });
});

describe('lines', () => {
  it('draws Ride Legs on the resolved shape, else stop-to-stop', () => {
    const shape = [[0, 0], [1, 1]];
    expect(build(metroJ, {}, new Map([[1, shape]])).lines[1]).toMatchObject({ coords: shape, color: legColor(metroJ.legs[1]), dash: false });
    expect(build(metroJ).lines[1].coords).toEqual(legCoords(metroJ.legs[1]));
  });
  it('draws a Walk Leg dashed grey on the street route, else a straight line', () => {
    const route = [[0, 0], [0.5, 0.5], [1, 1]];
    expect(build(metroJ, {}, new Map([[0, route]])).lines[0]).toEqual({ coords: route, color: WALK_COLOR, dash: true });
    const walk = metroJ.legs[0];
    expect(build(metroJ).lines[0].coords).toEqual([walk.from.coordinates, walk.to.coordinates]);
  });
  it('legCoords resolves real stop ids in order', () => {
    const c = legCoords(metroJ.legs[1]);
    expect(c).toHaveLength(5);
    expect(c[0]).toEqual(metroJ.legs[1].from.coordinates);
  });
});

describe('lines on a trip', () => {
  const dashed = (o) => build(busJ, { view: 'trip', ...o }).lines.filter((l) => l.dash).length;
  it('a Walk Leg already walked is not drawn: both walks on the first step, the last one from the ride on', () => {
    expect(dashed({ step: { legIndex: 0, kind: 'walk' } })).toBe(2);
    expect(dashed({ step: { legIndex: 1, kind: 'board' } })).toBe(1);
    expect(dashed({ step: { legIndex: 1, kind: 'ride' } })).toBe(1);
    expect(dashed({ step: { legIndex: 2, kind: 'walk' } })).toBe(1);
  });
  it('arrived (no step): no walk is drawn, the rides stay and the frame still spans the Journey', () => {
    const o = build(busJ, { view: 'trip', step: null });
    expect(o.lines).toHaveLength(1);
    expect(o.frame).toEqual(build(busJ).frame);
  });
  it('the detail view draws every Leg whatever the step', () => {
    expect(build(busJ, { step: { legIndex: 2, kind: 'walk' } }).lines).toHaveLength(3);
  });
});

describe('dots', () => {
  it('rings board and alight, small dots between, Destination ring in its colour', () => {
    const { dots } = build(metroJ);
    const ride = dots.filter((d) => d.color === legColor(metroJ.legs[1]));
    expect(ride.map((d) => d.ring)).toEqual([true, false, false, false, true]);
    expect(dots.at(-1)).toEqual({ coord: metroJ.legs[1].to.coordinates, ring: true, color: DEST_COLOR });
  });
  it('rings a Transfer stop (alight of one leg, board of the next)', () => {
    const [a, b] = metroJ.legs[1].stopIds.length ? [metroJ.legs[1], { ...metroJ.legs[1], from: metroJ.legs[1].to, to: metroJ.legs[1].from }] : [];
    const j = { legs: [a, b] };
    const rings = build(j).dots.filter((d) => d.ring && d.color !== DEST_COLOR);
    expect(rings).toHaveLength(4);
  });
});

describe('markers', () => {
  const ride = busJ.legs[1]; // bus 32, ends at 'Carrer de la Pau'
  const named = (name, id) => ({ ...ride, lines: ['40'], to: { ...ride.to, id, name } });

  it('stops: an entry and an exit per Ride Leg, in travel order', () => {
    const { stops } = build({ legs: [ride, { ...ride, from: ride.to, to: ride.from }] });
    expect(stops.map((s) => [s.sign, s.legIndex, s.mode])).toEqual([['entry', 0, 'bus'], ['exit', 0, 'bus'], ['entry', 1, 'bus'], ['exit', 1, 'bus']]);
    expect(stops[1].coord).toEqual(ride.to.coordinates);
  });

  it('a walk-only Journey has the Destination pill and nothing else', () => {
    const o = build({ legs: [metroJ.legs[0]] });
    expect([o.stops, o.badges, o.names]).toEqual([[], [], []]);
    expect(o.dest).toEqual({ coord: metroJ.legs[0].to.coordinates, name: 'Ayora' });
  });

  it('badges: at the mid point by length of the drawn path, planned line first, at most 3', () => {
    const leg = { ...metroJ.legs[1], lines: ['3', '5', '7', '9'] }; // planned departure is line 7
    const path = [[0, 0], [0.001, 0], [0.004, 0]]; // 3 of 4 units on the second segment
    const [b] = build({ legs: [leg] }, {}, new Map([[0, path]])).badges;
    expect(b.lines).toEqual(['7', '3', '5']);
    expect(b.coord[0]).toBeCloseTo(0.002, 6);
    expect(b).toMatchObject({ legIndex: 0, mode: 'metro', entry: leg.from.coordinates });
  });

  it('badges: with no shape the mid point is on the stop to stop path', () => {
    const [b] = build(metroJ).badges;
    expect(b.path).toEqual(legCoords(metroJ.legs[1]));
  });

  it('names: the text before " - " for EMT, one per alighting that is not the Destination', () => {
    const a = named('Misser Mascó - Monforte', '1');
    const b = { ...named('Colón', '70'), from: a.to, to: { ...ride.to, id: '70', name: 'Colón', coordinates: [-0.3, 39.4] } };
    const { names } = build({ legs: [a, b] });
    expect(names).toEqual([{ coord: a.to.coordinates, name: 'Misser Mascó', legIndex: 0, mode: 'bus' }]);
  });

  it('names: two stops that shorten to the same text keep their full names', () => {
    const a = named('Misser Mascó - Monforte', '1');
    const b = { ...named('Misser Mascó - Moliner', '2'), from: a.to, to: { ...ride.to, id: '2', name: 'Misser Mascó - Moliner', coordinates: [-0.3, 39.4] } };
    const c = { ...b, from: b.to, to: { ...ride.to, id: '3', name: 'Elsewhere', coordinates: [-0.2, 39.4] } };
    const { names } = build({ legs: [a, b, c] });
    expect(names.map((n) => n.name)).toEqual(['Misser Mascó - Monforte', 'Misser Mascó - Moliner']);
  });

  it('names: Metro names stay whole', () => {
    const leg = { ...metroJ.legs[1], to: { ...metroJ.legs[1].to, name: 'Alameda - Ayuntamiento', id: '69' } };
    const j = { legs: [leg, { ...leg, from: leg.to, to: { ...leg.from, name: 'Z' } }] };
    expect(build(j).names[0].name).toBe('Alameda - Ayuntamiento');
  });

  it('the last alighting at the Destination (same id and kind, or within 5 m) has no name', () => {
    expect(build(metroJ).names).toEqual([]);
    const near = { kind: 'user', name: 'Home', coordinates: [ride.to.coordinates[0] + 0.00002, ride.to.coordinates[1]] }; // ~1.7 m
    const j = { legs: [ride, { type: 'walk', from: ride.to, to: near, metres: 2, minutes: 0, platformMin: 0 }] };
    expect(build(j).names).toEqual([]);
    expect(build(j).dest.name).toBe('Home');
  });

  it('the last alighting away from the Destination keeps its name, and the Destination its pill and ring dot', () => {
    const o = build(busJ);
    expect(o.names.map((n) => n.name)).toEqual(['Carrer de la Pau']);
    expect(o.dest).toEqual({ coord: busJ.legs[2].to.coordinates, name: 'Colón' });
    expect(o.dots.at(-1).color).toBe(DEST_COLOR);
  });

  it('has no labels field any more', () => {
    expect(build(metroJ)).not.toHaveProperty('labels');
  });
});

describe('frame', () => {
  const walk = metroJ.legs[0];
  const ride = metroJ.legs[1];
  it('detail frames every drawn point', () => {
    const f = build(metroJ).frame;
    expect(f).toContainEqual(walk.from.coordinates);
    expect(f).toContainEqual(ride.to.coordinates);
  });
  it('trip with no step frames everything', () => {
    expect(build(metroJ, { view: 'trip' }).frame).toEqual(build(metroJ).frame);
  });
  it('trip walk step: position (or leg start) to leg end', () => {
    const step = { legIndex: 0, kind: 'walk' };
    expect(build(metroJ, { view: 'trip', step, position: [1, 2] }).frame).toEqual([[1, 2], walk.to.coordinates]);
    expect(build(metroJ, { view: 'trip', step }).frame).toEqual([walk.from.coordinates, walk.to.coordinates]);
  });
  it('trip board step: position to the boarding stop', () => {
    const step = { legIndex: 1, kind: 'board' };
    expect(build(metroJ, { view: 'trip', step, position: [1, 2] }).frame).toEqual([[1, 2], ride.from.coordinates]);
    expect(build(metroJ, { view: 'trip', step }).frame).toEqual([ride.from.coordinates, ride.from.coordinates]);
  });
  it('trip ride step: the leg stops', () => {
    expect(build(metroJ, { view: 'trip', step: { legIndex: 1, kind: 'ride' } }).frame).toEqual(legCoords(ride));
  });
});

describe('resolveLegShape', () => {
  beforeEach(() => vi.clearAllMocks());
  const walk = metroJ.legs[0];
  it('routes a walk from the live fix when given, else the leg start', async () => {
    routeWalk.mockResolvedValue([[9, 9]]);
    expect(await resolveLegShape(walk, { from: [1, 2] })).toEqual([[9, 9]]);
    expect(routeWalk).toHaveBeenCalledWith([1, 2], walk.to.coordinates);
    await resolveLegShape(walk);
    expect(routeWalk).toHaveBeenLastCalledWith(walk.from.coordinates, walk.to.coordinates);
  });
  it('slices the Metro track on the planned Line, without the L4 OSM download when no Line is L4', async () => {
    loadLine4Osm.mockClear();
    sliceMetroTrack.mockReturnValue([[1, 1]]);
    expect(await resolveLegShape(metroJ.legs[1])).toEqual([[1, 1]]);
    expect(loadLine4Osm).not.toHaveBeenCalled();
    expect(sliceMetroTrack).toHaveBeenCalledWith('7', legCoords(metroJ.legs[1]));
  });
  it('loads the L4 OSM track before slicing a leg that lists Line 4', async () => {
    loadLine4Osm.mockClear();
    sliceMetroTrack.mockReturnValue([[1, 1]]);
    await resolveLegShape({ ...metroJ.legs[1], lines: ['4'], departures: [] });
    expect(loadLine4Osm).toHaveBeenCalledTimes(1);
  });
  it('tries the leg other Metro Lines when the planned one does not fit', async () => {
    const leg = { ...metroJ.legs[1], lines: ['7', '5'] };
    sliceMetroTrack.mockImplementation((line) => (line === '5' ? [[2, 2]] : null));
    expect(await resolveLegShape(leg)).toEqual([[2, 2]]);
  });
  it('falls back station by station: only the section with no track is straight', async () => {
    const leg = { ...metroJ.legs[1], stopIds: ['122', '121', '120'] }; // Ayora, Amistat, Aragó
    const [a, b, c] = legCoords(leg);
    const bend = [(a[0] + b[0]) / 2, a[1] + 0.001];
    // Only Ayora -> Amistat has track; the whole leg and Amistat -> Aragó do not.
    sliceMetroTrack.mockImplementation((_, pts) => (pts.length === 2 && pts[0] === a ? [a, bend, b] : null));
    expect(await resolveLegShape(leg)).toEqual([a, bend, b, c]);
    sliceMetroTrack.mockReturnValue(null);
    expect(await resolveLegShape(leg)).toBeNull();
  });
  it('tries the planned bus line, then the leg other lines, else null', async () => {
    const leg = { ...busJ.legs[1], lines: ['32', '40'] };
    loadBusShapes.mockImplementation(async (l) => ({ l }));
    sliceBusShape.mockImplementation((s) => (s.l === '40' ? [[5, 5]] : null));
    expect(await resolveLegShape(leg)).toEqual([[5, 5]]);
    sliceBusShape.mockReturnValue(null);
    expect(await resolveLegShape(leg)).toBeNull();
  });
  it('treats a failed shape load as no shape', async () => {
    loadBusShapes.mockRejectedValue(new Error('x'));
    expect(await resolveLegShape(busJ.legs[1])).toBeNull();
  });
});
