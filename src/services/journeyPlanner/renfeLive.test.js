// #237: Renfe Ride Legs are re-timed from the GTFS-RT delay, matched by train number; "scheduled" without a match.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { liveJourney, arrivalsKey } from './liveJourney';

vi.mock('../renfeLiveService', () => ({ fetchRenfeTrains: vi.fn(), fetchRenfeSalidas: vi.fn() }));
vi.mock('../stationTimetableData', () => ({
  loadRenfeTimetable: async () => ({
    calendar: { feedEnd: '20261231', dates: { '20261216': ['0'], '20261217': ['0'] } },
    lines: [{ line: 'C1', patterns: [{ h: 'Gandia', s: '65001 65002 65003', o: '0 10 20' }], starts: { 0: { 0: [600, 60] } }, numbers: { 0: { 0: ['10001', '10002'] } } }],
  }),
}));
const { fetchLegArrivals } = await import('./liveArrivals');
const { fetchRenfeTrains, fetchRenfeSalidas } = await import('../renfeLiveService');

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

  it('unmatched trains give no row: they stay scheduled', async () => {
    fetchRenfeTrains.mockResolvedValue([]);
    fetchRenfeSalidas.mockResolvedValue([]);
    expect(await fetchLegArrivals(leg, (ms) => ms)).toEqual([]);
  });
});
