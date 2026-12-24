// #237: Renfe Ride Legs are re-timed from the GTFS-RT delay, matched by train number; "scheduled" without a match.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { liveJourney, arrivalsKey } from './liveJourney';

vi.mock('../renfeLiveService', () => ({ fetchRenfeTrains: vi.fn(), fetchRenfeSalidas: vi.fn(), cancelledTrainNumbers: vi.fn(() => new Set()) }));
vi.mock('../stationTimetableData', () => ({
  loadRenfeTimetable: async () => ({
    calendar: { feedEnd: '20261231', dates: { '20261216': ['0'], '20261217': ['0'] } },
    lines: [{ line: 'C1', patterns: [{ h: 'Gandia', s: '65001 65002 65003', o: '0 10 20' }], starts: { 0: { 0: [600, 60] } }, numbers: { 0: { 0: ['10001', '10002'] } } }],
  }),
}));
const { fetchLegArrivals } = await import('./liveArrivals');
const { fetchRenfeTrains, fetchRenfeSalidas, cancelledTrainNumbers } = await import('../renfeLiveService');

const AT = 600;
const dep = (atMin, number) => ({ atMin, live: false, line: 'C1', headsign: 'Gandia', number });
const ride = {
  type: 'ride', mode: 'renfe', lines: ['C1'], headsign: 'Gandia', from: { id: '65001', name: 'A', coordinates: [0, 0] }, to: { id: '65003', name: 'C', coordinates: [0, 0] },
  departMin: AT + 10, arriveMin: AT + 30, stopsCount: 3, departures: [dep(AT + 10, '10001'), dep(AT + 70, '10002')],
};
const journey = { id: 'j', legs: [ride], departMin: AT + 10, arriveMin: AT + 30 };
const key = arrivalsKey(ride);
const run = (rows) => liveJourney(journey, { nowMin: AT, arrivals: { [key]: rows } });

describe('Renfe live re-timing (#237)', () => {
  it('a delayed train moves the departure, the arrival and the Journey total', () => {
    const base = run([]);
    const out = run([{ atMin: AT + 15, live: true, number: '10001', line: 'C1' }]);
    expect(out.legs[0].departMin).toBe(AT + 15);
    expect(out.legs[0].arriveMin).toBe(AT + 35);
    expect(out.totalMin).toBe(base.totalMin + 5);
    expect(out.legs[0].departures[0]).toMatchObject({ live: true, number: '10001', headsign: 'Gandia' });
  });

  it('a train already past the boarding station is dropped and the next departure is offered', () => {
    const out = run([{ number: '10001', line: 'C1', passed: true }]);
    expect(out.legs[0].departMin).toBe(AT + 70);
    expect(out.legs[0].departures.map((d) => d.number)).toEqual(['10002']);
  });

  it('no live data: every departure stays scheduled, no error', () => {
    const out = run([]);
    expect(out.legs[0].departures.map((d) => d.live)).toEqual([false, false]);
    expect(out.legs[0].departMin).toBe(AT + 10);
  });

  it('the platform of the live row shows on its departure', () => {
    const out = run([{ atMin: AT + 10, number: '10001', line: 'C1', platform: '3' }]);
    expect(out.legs[0].departures[0].platform).toBe('3');
  });
});

// #288: a Cancelled Train is listed (flagged) but never planned, chosen or waited for; none left re-plans like a missed one.
describe('Renfe Cancelled Train in the Journey (#288)', () => {
  const off = { atMin: AT + 10, number: '10001', line: 'C1', cancelled: true };
  const board = { legIndex: 0, kind: 'board', since: AT };

  it('cannot be the planned departure, and the next one is planned', () => {
    const out = run([off]);
    expect(out.legs[0].departMin).toBe(AT + 70);
    expect(out.legs[0].departures[0]).toMatchObject({ number: '10001', cancelled: true });
    expect(out.stale).toBeUndefined();
  });

  it('cannot be chosen', () => {
    const out = liveJourney(journey, { nowMin: AT, arrivals: { [key]: [off] }, chosen: { departMin: AT + 10, line: 'C1', headsign: 'Gandia' } });
    expect(out.legs[0].departMin).toBe(AT + 70);
  });

  it('cancelled after planning: the held departure moves to the next one', () => {
    const held = { legIndex: 0, departMin: AT + 10, line: 'C1', headsign: 'Gandia' };
    expect(liveJourney(journey, { nowMin: AT, arrivals: { [key]: [] }, locked: held, trip: board }).legs[0].departMin).toBe(AT + 10);
    expect(liveJourney(journey, { nowMin: AT, arrivals: { [key]: [off] }, locked: held, trip: board }).legs[0].departMin).toBe(AT + 70);
  });

  it('none left: the Journey is stale, so it plans again as for a missed train', () => {
    const only = { ...journey, legs: [{ ...ride, departures: [dep(AT + 10, '10001')] }] };
    const out = liveJourney(only, { nowMin: AT, arrivals: { [key]: [off] } });
    expect(out.stale).toBe(true);
  });

  it('a user already on board is not affected', () => {
    const out = liveJourney(journey, { nowMin: AT + 11, arrivals: { [key]: [off] }, trip: { legIndex: 0, kind: 'ride', departMin: AT + 10 } });
    expect(out.legs[0].departMin).toBe(AT + 10);
    expect(out.stale).toBeUndefined();
  });

  it('a train listed as cancelled by the plan is usable again once a live row shows it running', () => {
    const planned = { ...journey, legs: [{ ...ride, departMin: AT + 70, departures: [{ ...dep(AT + 10, '10001'), cancelled: true }, dep(AT + 70, '10002')] }] };
    const out = liveJourney(planned, { nowMin: AT, arrivals: { [key]: [{ atMin: AT + 12, live: true, number: '10001', line: 'C1' }] } });
    expect(out.legs[0].departures[0].cancelled).toBeUndefined();
    expect(out.legs[0].departMin).toBe(AT + 12);
  });

  it('a Cancelled Train whose time has passed is not reported as missed', () => {
    const at = (rows) => liveJourney(journey, { nowMin: AT + 12, arrivals: { [key]: rows } }).legs[0].missedMin;
    expect(at([])).toBe(AT + 10);
    expect(at([off])).toBeUndefined();
  });

  it('a train of tomorrow with the same number stays usable', () => {
    const tomorrow = { ...ride, departures: [dep(AT + 10 + 1440, '10001')], departMin: AT + 10 + 1440 };
    const out = liveJourney({ ...journey, legs: [tomorrow] }, { nowMin: AT, arrivals: { [key]: [off] } });
    expect(out.legs[0].departures[0].cancelled).toBeUndefined();
    expect(out.stale).toBeUndefined();
  });
});

describe('fetchLegArrivals: Renfe', () => {
  beforeEach(() => vi.clearAllMocks());
  const leg = { ...ride, from: { ...ride.from, id: '65002' } };

  it('matches the live delay by train number (renfeBoard) and returns plan minutes', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9, 55), toFake: ['Date'] });
    fetchRenfeTrains.mockResolvedValue([
      { tripId: '4049X10001C1', nextStop: 'renfe:65001', delaySec: 300 }, // 10001 not yet at 65002: +5
      { tripId: '4049X10002C1', nextStop: 'renfe:65003', delaySec: 0 }, // 10002 already past 65002
    ]);
    fetchRenfeSalidas.mockResolvedValue([{ tripId: '4049X10001C1', platform: '2' }]);
    const out = await fetchLegArrivals(leg, (ms) => ms / 60000 - Date.now() / 60000 + 595); // 09:55 = 595
    vi.useRealTimers();
    expect(fetchRenfeTrains).toHaveBeenCalledTimes(1);
    expect(fetchRenfeSalidas).toHaveBeenCalledWith('65002');
    expect(out).toEqual([
      expect.objectContaining({ number: '10001', line: 'C1', atMin: 615, platform: '2' }),
      { number: '10002', line: 'C1', passed: true },
    ]);
  });

  it('atMin is the whole service-day minute even when "now" has seconds (#279)', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9, 55, 50), toFake: ['Date'] });
    fetchRenfeTrains.mockResolvedValue([{ tripId: '4049X10001C1', nextStop: 'renfe:65001', delaySec: 300 }]);
    fetchRenfeSalidas.mockResolvedValue([]);
    const midnight = new Date(2026, 11, 16).getTime();
    const out = await fetchLegArrivals(leg, (ms) => (ms - midnight) / 60000);
    vi.useRealTimers();
    expect(out.find((r) => r.number === '10001').atMin).toBe(615);
  });

  it('tomorrow\'s run of the same number does not replace today\'s delayed row', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9, 55), toFake: ['Date'] });
    fetchRenfeTrains.mockResolvedValue([{ tripId: '4049X10001C1', nextStop: 'renfe:65001', delaySec: 300 }]);
    fetchRenfeSalidas.mockResolvedValue([{ tripId: '4049X10001C1', platform: '2' }]); // the salidas platform also tags tomorrow's row
    const out = await fetchLegArrivals(leg, (ms) => ms / 60000 - Date.now() / 60000 + 595);
    vi.useRealTimers();
    expect(out.filter((r) => r.number === '10001')).toEqual([expect.objectContaining({ atMin: 615, live: true })]);
  });

  it('a Cancelled Train of today comes back as a cancelled row (#288)', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9, 55), toFake: ['Date'] });
    fetchRenfeTrains.mockResolvedValue([]);
    fetchRenfeSalidas.mockResolvedValue([]);
    cancelledTrainNumbers.mockReturnValueOnce(new Set(['10001']));
    const out = await fetchLegArrivals(leg, (ms) => ms / 60000 - Date.now() / 60000 + 595);
    vi.useRealTimers();
    expect(out).toEqual([expect.objectContaining({ number: '10001', line: 'C1', atMin: 610, cancelled: true })]);
  });

  it('a Cancelled Train keeps its row after its minute, so the Journey does not call it missed (#288)', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 10, 12), toFake: ['Date'] });
    fetchRenfeTrains.mockResolvedValue([]);
    fetchRenfeSalidas.mockResolvedValue([]);
    cancelledTrainNumbers.mockReturnValueOnce(new Set(['10001']));
    const rows = await fetchLegArrivals(leg, (ms) => ms / 60000 - Date.now() / 60000 + 612);
    vi.useRealTimers();
    expect(rows).toEqual([expect.objectContaining({ number: '10001', atMin: 610, cancelled: true })]);
    expect(liveJourney(journey, { nowMin: 612, arrivals: { [key]: rows } }).legs[0].missedMin).toBeUndefined();
  });

  it('unmatched trains give no row: they stay scheduled', async () => {
    fetchRenfeTrains.mockResolvedValue([]);
    fetchRenfeSalidas.mockResolvedValue([]);
    expect(await fetchLegArrivals(leg, (ms) => ms)).toEqual([]);
  });
});

describe('the last Renfe train is cancelled while the user waits (#331)', () => {
  it('the trip does not board it by the clock', async () => {
    const { advanceTrip, tripOf, tripView, INITIAL_TRIP } = await import('./tripProgress');
    const at = [-0.377, 39.4665];
    const st = { id: '65001', name: 'A', coordinates: at };
    const leg = { ...ride, from: st, stopIds: ['65001', '65002', '65003'], stopNames: ['A', 'B', 'C'], stopOffsets: [0, 10, 20], departures: [dep(AT + 10, '10001')], listEnds: true };
    const j = { id: 'r', legs: [leg], leaveMin: AT + 10, arriveMin: AT + 30, totalMin: 30, transfers: 0, walkMetres: 0 };
    const arrivals = { [arrivalsKey(leg)]: [{ cancelled: true, atMin: AT + 10, number: '10001', line: 'C1', headsign: 'Gandia' }] };
    let s = INITIAL_TRIP; let live;
    for (let m = AT; m <= AT + 40; m += 1 / 6) for (let n = 0; n < 4; n += 1) {
      live = liveJourney(j, { nowMin: m, origin: { coordinates: at }, arrivals, locked: s.held ?? undefined, trip: tripOf(s, j) });
      s = advanceTrip(s, live, { nowMin: m, wallMs: m * 60000, fix: { position: at, accuracy: 5, fixAtMs: m * 60000 } });
    }
    expect(live.legs[0].noDeparture).toBe(true);
    expect(tripView(s, live).steps.map((x) => x.status)).toEqual(['current', 'next']);
  });
});
