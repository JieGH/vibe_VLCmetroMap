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
    expect(labels[0]).toEqual({ coord: metroJ.legs[1].from.coordinates, role: 'board', mode: 'metro', name: 'Ayora', legIndexes: [1], signs: ['entry'] });
    expect(labels[1]).toEqual({ coord: metroJ.legs[1].to.coordinates, role: 'dest', mode: 'metro', name: 'Colón', legIndexes: [1], signs: ['exit'] });
  });
  it('EMT board carries every line and no name', () => {
    const leg = { ...busJ.legs[1], lines: ['32', '40', '41'] };
    const l = build({ legs: [busJ.legs[0], leg, busJ.legs[2]] }).labels[0];
    expect(l).toMatchObject({ role: 'board', mode: 'bus', lines: ['32', '40', '41'] });
    expect(l).not.toHaveProperty('name');
    expect(l.signs).toEqual(['entry']);
  });
  it('EMT alight carries the full stop name and no lines, before a final walk', () => {
    const l = build(busJ).labels;
    expect(l.map((x) => x.role)).toEqual(['board', 'alight', 'dest']);
    expect(l[1]).toMatchObject({ mode: 'bus', name: 'Carrer de la Pau', signs: ['exit'] });
    expect(l[1]).not.toHaveProperty('lines');
    expect(l[1]).not.toHaveProperty('below');
    expect(l[2]).toEqual({ coord: busJ.legs[2].to.coordinates, role: 'dest', mode: 'metro', name: 'Colón' }); // no sign
  });
  it('same station transfer is one exit+entry label, with a zero walk between or not', () => {
    const [a, b] = [metroJ.legs[1], { ...metroJ.legs[1], from: metroJ.legs[1].to, to: metroJ.legs[1].from, lines: ['3'] }];
    const walk = { type: 'walk', from: a.to, to: a.to, metres: 0, minutes: 0, platformMin: 0 };
    [[a, b], [a, walk, b]].forEach((legs) => {
      const labels = build({ legs }).labels;
      expect(labels.map((l) => l.role)).toEqual(['board', 'transfer', 'dest']);
      expect(labels[1]).toEqual({ coord: a.to.coordinates, role: 'transfer', mode: 'metro', name: 'Colón', legIndexes: [0, legs.length - 1], signs: ['exit', 'entry'] });
      expect(labels[0].legIndexes).toEqual([0]);
    });
  });
  it('same bus stop transfer carries the stop name and the next lines', () => {
    const a = busJ.legs[1];
    const b = { ...a, from: a.to, to: a.from, lines: ['40', '41', '60'] };
    const l = build({ legs: [a, b] }).labels[1];
    expect(l).toMatchObject({ role: 'transfer', mode: 'bus', name: 'Carrer de la Pau', lines: ['40', '41', '60'], signs: ['exit', 'entry'] });
    expect(l).not.toHaveProperty('below');
  });
  it('bus to bus at different stops under 150 m: exit above, entry below; farther: both above', () => {
    const a = busJ.legs[1];
    const near = { ...a.to, id: '9999', name: 'Next door', coordinates: [a.to.coordinates[0] + 0.0005, a.to.coordinates[1]] }; // ~42 m
    const far = { ...near, coordinates: [a.to.coordinates[0] + 0.005, a.to.coordinates[1]] }; // ~420 m
    const labels = (from) => build({ legs: [a, { ...a, lines: ['40'], from, to: a.from }] }).labels;
    const n = labels(near);
    expect(n[1]).toMatchObject({ role: 'alight', name: 'Carrer de la Pau', signs: ['exit'] });
    expect(n[1]).not.toHaveProperty('below');
    expect(n[2]).toMatchObject({ role: 'transfer', lines: ['40'], signs: ['entry'], below: true });
    expect(n[2]).not.toHaveProperty('name');
    expect(labels(far)[2]).not.toHaveProperty('below');
  });
  it('bus to metro keeps each mode and puts every alighting on a label', () => {
    const j = { legs: [busJ.legs[1], { ...metroJ.legs[1], from: { ...metroJ.legs[1].from, coordinates: [busJ.legs[1].to.coordinates[0] + 0.0004, busJ.legs[1].to.coordinates[1]] } }] };
    const l = build(j).labels;
    expect(l.map((x) => [x.role, x.mode, x.signs.join('+')])).toEqual([['board', 'bus', 'entry'], ['alight', 'bus', 'exit'], ['transfer', 'metro', 'entry'], ['dest', 'metro', 'exit']]);
    expect(l[2].below).toBe(true);
  });
  it('the last alighting merges into the Destination (same place, or within 5 m)', () => {
    const l = build({ legs: [metroJ.legs[1]] }).labels;
    expect(l).toHaveLength(2);
    const ride = busJ.legs[1];
    const close = { ...ride.to, kind: 'user', id: undefined, coordinates: [ride.to.coordinates[0] + 0.00002, ride.to.coordinates[1]] }; // ~1.7 m
    const m = build({ legs: [ride, { type: 'walk', from: ride.to, to: close, metres: 2, minutes: 0, platformMin: 0 }] }).labels;
    expect(m.at(-1)).toMatchObject({ role: 'dest', signs: ['exit'], name: close.name });
    expect(m).toHaveLength(2);
  });
  it('a distinct last alighting within 150 m of the Destination is drawn below it', () => {
    const ride = busJ.legs[1];
    const dest = { kind: 'user', name: 'Home', coordinates: [ride.to.coordinates[0] + 0.0005, ride.to.coordinates[1]] };
    const l = build({ legs: [ride, { type: 'walk', from: ride.to, to: dest, metres: 42, minutes: 1, platformMin: 0 }] }).labels;
    expect(l[1]).toMatchObject({ role: 'alight', below: true, signs: ['exit'] });
    expect(l[2]).toEqual({ coord: dest.coordinates, role: 'dest', mode: null, name: 'Home' });
  });
  it('later Ride Legs are Transfers; a bus-stop-free walk end has no mode', () => {
    const j = { legs: [metroJ.legs[1], busJ.legs[1], busJ.legs[2]] };
    expect(build(j).labels.map((l) => l.role)).toEqual(['board', 'alight', 'transfer', 'alight', 'dest']);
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
