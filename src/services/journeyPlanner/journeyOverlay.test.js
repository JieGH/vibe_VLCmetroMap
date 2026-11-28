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

describe('labels', () => {
  it('Metro board carries the station name, Destination its name', () => {
    const { labels } = build(metroJ);
    expect(labels[0]).toEqual({ coord: metroJ.legs[1].from.coordinates, role: 'board', mode: 'metro', name: 'Ayora' });
    expect(labels[1]).toEqual({ coord: metroJ.legs[1].to.coordinates, role: 'dest', mode: 'metro', name: 'Colón' });
  });
  it('EMT board carries every line and no name', () => {
    const leg = { ...busJ.legs[1], lines: ['32', '40', '41'] };
    const l = build({ legs: [busJ.legs[0], leg, busJ.legs[2]] }).labels[0];
    expect(l).toMatchObject({ role: 'board', mode: 'bus', lines: ['32', '40', '41'] });
    expect(l).not.toHaveProperty('name');
  });
  it('later Ride Legs are Transfers; a bus-stop-free walk end has no mode', () => {
    const j = { legs: [metroJ.legs[1], busJ.legs[1], busJ.legs[2]] };
    expect(build(j).labels.map((l) => l.role)).toEqual(['board', 'transfer', 'dest']);
    expect(build(j).labels.at(-1).mode).toBe('metro'); // Colón is a station
  });
  it('walk-only Journey has just a Destination label', () => {
    const j = { legs: [metroJ.legs[0]] };
    expect(build(j).labels.map((l) => l.role)).toEqual(['dest']);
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
  it('drops a street walk that loops more than twice the straight line (the straight line is drawn instead)', async () => {
    const leg = { ...walk, from: { coordinates: [-0.37, 39.47] }, to: { coordinates: [-0.369, 39.47] } }; // about 86 m apart
    routeWalk.mockResolvedValue([[-0.37, 39.47], [-0.37, 39.4702], [-0.369, 39.4702], [-0.369, 39.47]]); // about 130 m
    expect(await resolveLegShape(leg)).not.toBeNull();
    routeWalk.mockResolvedValue([[-0.37, 39.47], [-0.37, 39.472], [-0.369, 39.472], [-0.369, 39.47]]); // about 530 m
    expect(await resolveLegShape(leg)).toBeNull();
  });
  it('slices the Metro track on the planned Line after loading L4 OSM', async () => {
    sliceMetroTrack.mockReturnValue([[1, 1]]);
    expect(await resolveLegShape(metroJ.legs[1])).toEqual([[1, 1]]);
    expect(loadLine4Osm).toHaveBeenCalled();
    expect(sliceMetroTrack).toHaveBeenCalledWith('7', legCoords(metroJ.legs[1]));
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
