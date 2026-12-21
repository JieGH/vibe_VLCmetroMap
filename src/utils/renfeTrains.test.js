import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { snapToShape, pointAlong, snapTrain, trainMarkerProps, delayMinutes, mergeTrains, createRenfePoller, trainAtPoint, trainShownFor, STALE_MS, POLL_MS, SNAP_MAX_M } from './renfeTrains';
import { startRenfeTrains } from './renfeTrainLayer';

// A straight track east along lat 39.5 (about 860 m a 0.01 deg) and its return shape.
const east = [[-0.40, 39.5], [-0.39, 39.5], [-0.38, 39.5]];
const shapes = {
  '40_C1': { line: 'C1', coords: east },
  '40_C1_INV': { line: 'C1', coords: [...east].reverse() },
  '40_C2': { line: 'C2', coords: [[-0.40, 39.6], [-0.38, 39.6]] },
};
const fix = (over = {}) => ({ tripId: 't1', line: 'C1', lat: 39.5004, lon: -0.39, ts: 1_000_000, nextStop: null, delaySec: 0, ...over });

describe('snapping a fix onto the line shape', () => {
  it('measures along and distance', () => {
    const s = snapToShape(east, [-0.39, 39.5004]);
    expect(s.distance).toBeGreaterThan(40);
    expect(s.distance).toBeLessThan(50);
    expect(s.along).toBeGreaterThan(800);
    expect(s.along).toBeLessThan(900);
  });
  it('pointAlong returns a point on the shape', () => {
    const [lon, lat] = pointAlong(east, snapToShape(east, [-0.39, 39.5004]).along);
    expect(lat).toBeCloseTo(39.5, 6);
    expect(lon).toBeCloseTo(-0.39, 4);
  });
  it('uses only shapes of the train line', () => {
    expect(snapTrain(shapes, fix({ line: 'C2' }))).toBeNull(); // 11 km from the C2 shape
    expect(snapTrain(shapes, fix({ line: 'C5' }))).toBeNull();
  });
  it('leaves a fix far from the line unsnapped', () => {
    expect(snapTrain(shapes, fix({ lat: 39.5 + (SNAP_MAX_M + 50) / 110540 }))).toBeNull();
  });
  it('keeps the direction the train moves in, never going back on a shape', () => {
    const first = snapTrain(shapes, fix({ lon: -0.39 }));
    const later = snapTrain(shapes, fix({ lon: -0.385 }), first);
    // moving east: the forward shape is the outbound one, whichever the first fix picked
    expect(later.key).toBe('40_C1');
    expect(later.along).toBeGreaterThan(snapTrain(shapes, fix({ lon: -0.39 })).along);
  });
});

describe('marker props', () => {
  const now = 1_000_000 + 60_000;
  it('shows the line label in its colour, with a delay badge from 5 min', () => {
    expect(trainMarkerProps(fix({ line: 'C2', delaySec: 269 }), now)).toMatchObject({ label: 'C2', color: '#F8C431', darkText: true, badge: '' });
    expect(trainMarkerProps(fix({ delaySec: 300 }), now)).toMatchObject({ label: 'C1', badge: '+5', darkText: false });
  });
  it('labels a regional train R', () => {
    expect(trainMarkerProps(fix({ line: 'Regional' }), now).label).toBe('R');
  });
  it('fades a fix older than 3 minutes', () => {
    expect(trainMarkerProps(fix(), 1_000_000 + STALE_MS).faded).toBe(false);
    expect(trainMarkerProps(fix(), 1_000_000 + STALE_MS + 1).faded).toBe(true);
  });
});

describe('a failing feed', () => {
  it('keeps the last fixes so they age and fade, with no error', () => {
    const last = [fix()];
    const kept = mergeTrains(last, [], 1_000_000 + STALE_MS + 1000);
    expect(kept).toEqual(last);
    expect(trainMarkerProps(kept[0], 1_000_000 + STALE_MS + 1000).faded).toBe(true);
  });
  it('takes a long-dead train off the map', () => {
    expect(mergeTrains([fix()], [], 1_000_000 + 20 * 60000)).toEqual([]);
  });
});

describe('the poll', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fetches now and every 30 s', async () => {
    const fetchTrains = vi.fn(async () => [fix()]);
    const p = createRenfePoller({ fetchTrains, onTrains: () => {}, doc: { hidden: false, addEventListener() {}, removeEventListener() {} } });
    p.start();
    expect(fetchTrains).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(POLL_MS * 2);
    expect(fetchTrains).toHaveBeenCalledTimes(3);
    p.stop();
    vi.advanceTimersByTime(POLL_MS * 2);
    expect(fetchTrains).toHaveBeenCalledTimes(3);
  });
  it('pauses while the page is hidden and fetches at once when it is back', () => {
    const fetchTrains = vi.fn(async () => []);
    const live = { hidden: false, listener: null, addEventListener: (_, f) => { live.listener = f; }, removeEventListener: () => {} };
    const p = createRenfePoller({ fetchTrains, onTrains: () => {}, doc: live });
    p.start();
    live.hidden = true; live.listener();
    vi.advanceTimersByTime(POLL_MS * 4);
    expect(fetchTrains).toHaveBeenCalledTimes(1);
    live.hidden = false; live.listener();
    expect(fetchTrains).toHaveBeenCalledTimes(2);
    p.stop();
  });
  it('does not start hidden', () => {
    const fetchTrains = vi.fn(async () => []);
    createRenfePoller({ fetchTrains, onTrains: () => {}, doc: { hidden: true, addEventListener() {}, removeEventListener() {} } }).start();
    expect(fetchTrains).not.toHaveBeenCalled();
  });
});

describe('delayMinutes', () => {
  it('rounds to whole minutes, never below 0, so the badge and the panel agree', () => {
    expect([undefined, null, -90, 269, 270, 299].map(delayMinutes)).toEqual([0, 0, 0, 4, 5, 5]);
    expect(trainMarkerProps(fix({ delaySec: 299 }), 1_000_000).badge).toBe('+5');
  });
});

describe('tap priority', () => {
  it('picks the nearest train inside the radius, none outside', () => {
    const drawn = [{ id: 'a', x: 10, y: 10 }, { id: 'b', x: 14, y: 10 }];
    expect(trainAtPoint(drawn, { x: 13, y: 10 }, 18)).toBe('b');
    expect(trainAtPoint(drawn, { x: 100, y: 100 }, 18)).toBeNull();
  });
});

describe('which trains show for a selected station', () => {
  // C3 runs on the same trunk as C1, 10 m north of it (nearer to a fix just north of both).
  const trunk = { ...shapes, '40_C3': { line: 'C3', coords: east.map(([x, y]) => [x, y + 0.0001]) } };
  it('shows none without a station', () => {
    expect(trainShownFor(fix(), null, shapes)).toBe(false);
  });
  it('shows a train of one of the station lines only', () => {
    expect(trainShownFor(fix({ line: 'C1' }), ['C1', 'C2'], shapes)).toBe(true);
    expect(trainShownFor(fix({ line: 'C5' }), ['C1', 'C2'], shapes)).toBe(false);
  });
  it('shows a Regional train when a station line runs within the snap window of it', () => {
    expect(trainShownFor(fix({ line: 'Regional' }), ['C1'], shapes)).toBe(true);
    expect(trainShownFor(fix({ line: 'Regional', lat: 39.5002 }), ['C1'], trunk)).toBe(true); // C3 is nearer, C1 within the window
    expect(trainShownFor(fix({ line: 'Regional', lat: 39.5002 }), ['C3'], trunk)).toBe(true);
  });
  it('hides a Regional train that is only near lines the station lacks, or near none', () => {
    expect(trainShownFor(fix({ line: 'Regional' }), ['C2'], shapes)).toBe(false);
    expect(trainShownFor(fix({ line: 'Regional', lat: 39.9 }), ['C1'], shapes)).toBe(false);
  });
});

describe('the train layer follows the station selection', () => {
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const flush = () => new Promise((r) => setTimeout(r, 100)); // the layer imports maplibre-gl before it polls
  it('fetches nothing without a station', async () => {
    const fetchTrains = vi.fn(async () => []);
    const layer = startRenfeTrains({}, { stationLines: null, fetchTrains, loadShapes: async () => shapes, doc });
    await flush();
    expect(fetchTrains).not.toHaveBeenCalled();
    layer.stop();
  });
  it('the journey overlay (#238): `onlyTrains` stands for the station, one feed fetch, nothing more after stop', async () => {
    const fetchTrains = vi.fn(async () => []);
    const layer = startRenfeTrains({}, { stationLines: null, onlyTrains: () => [], fetchTrains, loadShapes: async () => shapes, doc });
    await flush();
    expect(fetchTrains).toHaveBeenCalledTimes(1);
    layer.stop();
    await flush();
    expect(fetchTrains).toHaveBeenCalledTimes(1);
  });
  it('fetches at once with a station, and no more after stop', async () => {
    const fetchTrains = vi.fn(async () => []);
    const layer = startRenfeTrains({}, { stationLines: ['C1'], fetchTrains, loadShapes: async () => shapes, doc });
    await flush();
    expect(fetchTrains).toHaveBeenCalledTimes(1);
    layer.stop();
    await flush();
    expect(fetchTrains).toHaveBeenCalledTimes(1);
  });
  // 10001 is due at 65001 at 10:00; predicted there at 10:05:47 (+347 s) so 6 min late (#257).
  const tt = { calendar: { feedEnd: '20261231', dates: { '20261216': ['0'] } }, lines: [{ line: 'C1', patterns: [{ h: 'Gandia', s: '65001 65002', o: '0 10' }], starts: { 0: { 0: [600] } }, numbers: { 0: { 0: ['10001'] } } }] };
  const only = { ...fix({ tripId: '4049X10001C1', delaySec: null }), nextArrival: { stopId: 'renfe:65001', at: new Date(2026, 11, 16, 10, 5, 47).getTime() } };
  const run = async (loadTimetable) => {
    const onTrains = vi.fn();
    const layer = startRenfeTrains({}, { stationLines: ['C2'], fetchTrains: async () => [{ ...only, ts: Date.now() }], loadShapes: async () => shapes, loadTimetable, onTrains, doc });
    await flush();
    layer.stop();
    return onTrains.mock.calls[0][0][0];
  };
  it('gives the markers and the panel the delay worked out from the predicted arrival (#257)', async () => {
    const train = await run(async () => tt);
    expect(train.delaySec).toBe(347);
    expect(trainMarkerProps(train, Date.now()).badge).toBe('+6');
  });
  it('passes trains unchanged when the timetable fails to load', async () => {
    const train = await run(async () => { throw new Error('offline'); });
    expect(train.delaySec).toBeNull();
  });
});
