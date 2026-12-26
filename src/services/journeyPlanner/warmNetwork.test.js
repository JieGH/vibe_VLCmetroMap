// @vitest-environment jsdom
// #363: opening a Station loads the planner data in the background, once, so a later "Nav" does not wait for the download.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ loads: 0, fail: false, tiles: [] }));
vi.mock('./walkRoute', async (orig) => { const real = await orig(); return { ...real, warmWalk: (c, m) => { h.tiles.push(c); return real.warmWalk(c, m); } }; });
vi.mock('../stationTimetableData', async (orig) => {
  const real = await orig();
  return { ...real, loadStationTimetable: (ids) => { h.loads++; return h.fail ? Promise.reject(new Error('offline')) : real.loadStationTimetable(ids); } };
});

const sants = { kind: 'user', name: 'Sants', coordinates: [-0.3437, 39.4676] };
const colon = { kind: 'station', name: 'Colon', coordinates: [-0.3667, 39.4701] };
const SAT = new Date(2026, 11, 19, 18, 0);

let planner;
beforeEach(async () => {
  vi.resetModules(); // each test is a new page load: the planner module starts empty
  h.loads = 0; h.fail = false; h.tiles = [];
  vi.stubGlobal('requestIdleCallback', (fn) => { fn(); return 1; });
  planner = await import('./index');
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); delete navigator.connection; });

const loaded = () => planner.getNetwork().then(() => h.loads);

describe('warmNetwork (#363)', () => {
  it('loads the data once, however many Stations open', async () => {
    planner.warmNetwork(); planner.warmNetwork(); planner.warmNetwork();
    expect(await loaded()).toBe(1);
  });

  it('loads the walk tiles around the Station and the user once each, at most four places in a page load', async () => {
    const at = (i) => [-0.4 + i * 0.01, 39.47];
    const jitter = [at(1)[0] + 0.0002, at(1)[1] + 0.0003]; // about 37 m from at(1), and it rounds to the same key (3 decimals)
    planner.warmNetwork([at(0), at(1)]); planner.warmNetwork([at(0), jitter]); // the same places again, and a GPS jitter
    planner.warmNetwork([at(2), at(3), at(4)]);
    await loaded();
    expect(h.tiles).toEqual([at(0), at(1), at(2), at(3)]);
    expect(h.loads).toBe(1);
  });

  it('does nothing when the browser reports data saver', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    planner.warmNetwork();
    expect(h.loads).toBe(0);
  });

  it('a plan started while the load runs joins it: one load only', async () => {
    planner.warmNetwork();
    const plan = await planner.planJourney(sants, colon, SAT);
    expect(plan.status).toBe('ok');
    expect(h.loads).toBe(1);
  });

  it('a failed load stays silent, and the plan after it loads the data again and works', async () => {
    h.fail = true;
    planner.warmNetwork();
    await new Promise((ok) => setTimeout(ok, 50)); // the failure must not surface as an unhandled rejection (vitest fails the run on one)
    expect(h.loads).toBe(1);
    h.fail = false;
    const plan = await planner.planJourney(sants, colon, SAT);
    expect(plan.status).toBe('ok');
    expect(h.loads).toBe(2);
  });

  it('waits for an idle moment, and uses a timer where requestIdleCallback is missing (Safari)', async () => {
    vi.unstubAllGlobals(); // no requestIdleCallback
    vi.useFakeTimers();
    planner.warmNetwork();
    expect(h.loads).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.loads).toBe(1);
  });
});
