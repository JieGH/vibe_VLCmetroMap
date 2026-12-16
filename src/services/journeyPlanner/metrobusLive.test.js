// #209: MetroBus Ride Legs are re-timed from live Estimations; an outage is MetroBus's, never EMT's.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { liveJourney, arrivalsKey } from './liveJourney';
import { fetchMetrobusArrivals, clearMetrobusCache, getMetrobusLastFailure, parseMetrobusEstimations } from '../metrobusArrivalService';
import { getEmtLastFailure } from '../emtArrivalService';

const AT = 600;
const ride = (mode) => ({
  type: 'ride', mode, lines: ['161'], headsign: 'Torrent', from: { id: '3460', name: 'Blasco', coordinates: [0, 0] }, to: { id: '9', name: 'B', coordinates: [0, 0] },
  departMin: AT + 10, arriveMin: AT + 30, stopsCount: 5,
  departures: [{ atMin: AT + 10, live: false, line: '161', headsign: 'Torrent' }, { atMin: AT + 40, live: false, line: '161', headsign: 'Torrent' }],
});
const journey = (mode) => ({ id: 'j', legs: [ride(mode)], departMin: AT + 10, arriveMin: AT + 30 });

describe('MetroBus live re-timing (#209)', () => {
  beforeEach(() => { clearMetrobusCache(); vi.restoreAllMocks(); });

  it('a live estimation re-times the first MetroBus Ride Leg and its Catchable Departure', () => {
    const j = journey('metrobus');
    const out = liveJourney(j, { nowMin: AT, arrivals: { [arrivalsKey(j.legs[0])]: [{ atMin: AT + 14, line: '161', headsign: 'Torrent' }] } });
    expect(out.legs[0].departMin).toBe(AT + 14);
    expect(out.legs[0].departures.find((d) => d.atMin === AT + 14).live).toBe(true);
  });

  it('Shared Stop: an EMT leg and a MetroBus leg at one id get separate arrivals', () => {
    expect(arrivalsKey(ride('bus'))).not.toBe(arrivalsKey(ride('metrobus')));
  });

  it('line suffix: an estimation of 161A is the leg line 161', () => {
    const rows = parseMetrobusEstimations([{ line: '161A', route: 'Torrent', estimations: [{ minutesToArrival: 4 }] }], { lines: ['161'] });
    expect(rows[0].line).toBe('161');
  });

  it('an outage keeps the timetable and is recorded by the MetroBus tracker, not EMT', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('network'));
    const rows = await fetchMetrobusArrivals('3460', { lines: ['161'], fetchFn, forceRefresh: true });
    expect(rows).toEqual([]);
    expect(getMetrobusLastFailure('3460')).toBe('unreachable');
    expect(getEmtLastFailure('3460')).toBeNull();
    const j = journey('metrobus');
    const out = liveJourney(j, { nowMin: AT, arrivals: { [arrivalsKey(j.legs[0])]: rows } });
    expect(out.legs[0].departMin).toBe(AT + 10);
  });
});
