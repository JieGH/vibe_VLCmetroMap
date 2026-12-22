import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import vp from './fixtures/renfe/vehicle_positions.json';
import tu from './fixtures/renfe/trip_updates.json';
import salidas from './fixtures/renfe/salidas_65000.json';
import { ROW_LIVE_MS } from '../utils/liveRow';
import { fetchRenfeTrains, fetchRenfeSalidas, cancelledTrainNumbers, clearRenfeCache, RENFE_CACHE_TTL_MS, VALENCIA_BOX, trainNumber } from './renfeLiveService';

const timetables = import.meta.glob('../data/renfe/L*.json', { eager: true, import: 'default' });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const feeds = { 'vehicle_positions.json': vp, 'trip_updates.json': tu };
const stubFeeds = (override = {}) => {
  const fetchMock = vi.fn(async (url) => {
    const name = String(url).split('/').pop();
    const body = override[name] ?? feeds[name];
    return body instanceof Response ? body : json(body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
// Header timestamp of the national feed, plus a few seconds, as "now".
const NOW_MS = (Number(vp.header.timestamp) + 15) * 1000;

beforeEach(() => {
  clearRenfeCache();
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cancelledTrainNumbers (#287)', () => {
  const cancel = (tripId) => ({ id: `TUCANCEL_${tripId}`, tripUpdate: { trip: { tripId, scheduleRelationship: 'CANCELED' } } });
  const withCancelled = (...ids) => stubFeeds({ 'trip_updates.json': { ...tu, entity: [...tu.entity, ...ids.map(cancel)] } });

  it('holds the train numbers of cancelled Valencia trips and no other region', async () => {
    withCancelled('4054L24270C1', '1054L24270C1', '2056X22358C3'); // 24270 is a real LC1 train; 10 and 20 are Madrid and another network
    await fetchRenfeTrains();
    expect([...cancelledTrainNumbers()]).toEqual(['24270']);
  });

  it('does not mark a train of which only one part is cancelled (ADR-0025 decision 5)', async () => {
    const run = (tripId) => ({ id: `TU_${tripId}`, tripUpdate: { trip: { tripId, scheduleRelationship: 'SCHEDULED' } } });
    const body = { ...tu, entity: [...tu.entity, cancel('4054L24270C1'), cancel('4054L24271C1'), run('4054L24270C2')] };
    stubFeeds({ 'trip_updates.json': body });
    await fetchRenfeTrains();
    expect([...cancelledTrainNumbers()]).toEqual(['24271']);
  });

  it('does not mark a train another trip of the same number moves in vehicle_positions, but a position on the cancelled trip itself does not save it', async () => {
    const pos = (tripId) => ({ id: `V_${tripId}`, vehicle: { trip: { tripId }, position: { latitude: 39.4, longitude: -0.4 }, timestamp: String(vp.header.timestamp) } });
    const cancelBoth = [cancel('4054L24270C1'), cancel('4054L24271C1')];
    stubFeeds({ 'trip_updates.json': { ...tu, entity: [...tu.entity, ...cancelBoth] }, 'vehicle_positions.json': { ...vp, entity: [...vp.entity, pos('4054L24270C2'), pos('4054L24271C1')] } });
    await fetchRenfeTrains();
    expect([...cancelledTrainNumbers()]).toEqual(['24271']);
  });

  it('keeps the last cancelled set when trip_updates fails alone, until ROW_LIVE_MS after the last good one', async () => {
    withCancelled('4054L24270C1');
    await fetchRenfeTrains();
    stubFeeds({ 'trip_updates.json': new Response('nope', { status: 500 }) });
    vi.setSystemTime(NOW_MS + RENFE_CACHE_TTL_MS + 1);
    await fetchRenfeTrains();
    expect([...cancelledTrainNumbers()]).toEqual(['24270']);
    vi.setSystemTime(NOW_MS + ROW_LIVE_MS + 1000);
    await fetchRenfeTrains();
    expect(cancelledTrainNumbers().size).toBe(0);
  });

  it('is empty when no trip is cancelled or the feed fails, and makes no request of its own', async () => {
    const fetchMock = stubFeeds();
    await fetchRenfeTrains();
    expect(cancelledTrainNumbers().size).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    clearRenfeCache();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await fetchRenfeTrains();
    expect(cancelledTrainNumbers().size).toBe(0);
  });

  it('forgets a cancellation once the feed has been silent for 90 s', async () => {
    withCancelled('4054L24270C1');
    await fetchRenfeTrains();
    vi.setSystemTime(NOW_MS + ROW_LIVE_MS + 1);
    expect(cancelledTrainNumbers().size).toBe(0);
  });
});

describe('fetchRenfeTrains', () => {
  it('keeps only trains inside the Valencia box, joined to their trip update', async () => {
    stubFeeds();
    const trains = await fetchRenfeTrains();
    expect(trains.map((t) => t.tripId).sort()).toEqual(['4049X24036C2', '4049X24037C2']);
    expect(VALENCIA_BOX.minLat).toBeLessThan(39.47);
    expect(VALENCIA_BOX.maxLat).toBeGreaterThan(39.47);
  });

  it('returns the line, position, next stop, delay and platform of a Cercanias train', async () => {
    stubFeeds();
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24037C2');
    expect(t).toEqual({
      tripId: '4049X24037C2', line: 'C2', lat: 39.466305, lon: -0.37739235,
      ts: 1797415549000, nextStop: 'renfe:65000', delaySec: 0, platform: '8', nextArrival: { stopId: 'renfe:64203', at: 1797419280000 },
    });
  });

  it('leaves the platform out when the label has none', async () => {
    stubFeeds();
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24036C2');
    expect(t).not.toHaveProperty('platform');
    expect(t.line).toBe('C2');
  });

  it('keeps the absolute predicted arrival and its stop when trip_updates has no delay (#253)', async () => {
    const noDelay = { stopTimeUpdate: [{ arrival: { time: '1797889307' }, stopId: '69107' }] };
    stubFeeds({ 'trip_updates.json': { ...tu, entity: [{ tripUpdate: { trip: { tripId: '4049X24036C2' }, ...noDelay } }] } });
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24036C2');
    expect(t.delaySec).toBeNull();
    expect(t.nextArrival).toEqual({ stopId: 'renfe:69107', at: 1797889307000 });
  });

  it('gives delaySec null for a train with no trip update', async () => {
    stubFeeds({ 'trip_updates.json': { ...tu, entity: [] } });
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24036C2');
    expect(t.delaySec).toBeNull();
    expect(t.nextStop).toBe('renfe:64006');
  });

  it('skips a malformed entity and keeps the rest of the feed', async () => {
    stubFeeds({ 'vehicle_positions.json': { ...vp, entity: [{ id: 'x', vehicle: { position: { latitude: 39.47, longitude: -0.37 } } }, { id: 'y' }, ...vp.entity] } });
    const trains = await fetchRenfeTrains();
    expect(trains.map((t) => t.tripId).sort()).toEqual(['4049X24036C2', '4049X24037C2']);
  });

  it('takes the position from the vehicle stop, the first trip update stop is the one after it', async () => {
    stubFeeds();
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24037C2');
    expect(tu.entity.find((e) => e.tripUpdate.trip.tripId === t.tripId).tripUpdate.stopTimeUpdate[0].stopId).toBe('64203');
    expect(t.nextStop).toBe('renfe:65000');
  });

  it('falls back to the first trip update stop when the vehicle has none', async () => {
    const entity = vp.entity.map((e) => { const v = { ...e.vehicle }; delete v.stopId; return { ...e, vehicle: v }; });
    stubFeeds({ 'vehicle_positions.json': { ...vp, entity } });
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24037C2');
    expect(t.nextStop).toBe('renfe:64203');
  });

  it('gives nextStop null when no stop id is known', async () => {
    const entity = vp.entity.map((e) => { const v = { ...e.vehicle }; delete v.stopId; return { ...e, vehicle: v }; });
    stubFeeds({ 'vehicle_positions.json': { ...vp, entity }, 'trip_updates.json': { ...tu, entity: [] } });
    const t = (await fetchRenfeTrains()).find((x) => x.tripId === '4049X24036C2');
    expect(t.nextStop).toBeNull();
  });

  it('serves repeats inside 30 s from one set of requests, and refetches after', async () => {
    const fetchMock = stubFeeds();
    await Promise.all([fetchRenfeTrains(), fetchRenfeTrains()]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await fetchRenfeTrains();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW_MS + RENFE_CACHE_TTL_MS + 1);
    await fetchRenfeTrains();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('resolves to an empty list when every feed fails, without caching the failure', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('fetch failed'); });
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchRenfeTrains()).toEqual([]);
    stubFeeds();
    expect((await fetchRenfeTrains()).length).toBe(2);
  });

  it('returns the last good answer for 90 s after a failed poll, then an empty list', async () => {
    stubFeeds();
    expect((await fetchRenfeTrains()).length).toBe(2);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    vi.setSystemTime(NOW_MS + RENFE_CACHE_TTL_MS + 1);
    expect((await fetchRenfeTrains()).length).toBe(2);
    vi.setSystemTime(NOW_MS + ROW_LIVE_MS + 1);
    expect(await fetchRenfeTrains()).toEqual([]);
  });

  it('ignores an HTML or malformed answer', async () => {
    stubFeeds({ 'vehicle_positions.json': new Response('<html>blocked</html>', { status: 200 }) });
    const trains = await fetchRenfeTrains();
    expect(trains).toEqual([]);
  });

  it('calls the same-origin /api/renfe route in the browser', async () => {
    const fetchMock = stubFeeds();
    await fetchRenfeTrains();
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/renfe/trip_updates.json', '/api/renfe/vehicle_positions.json']);
  });

  it('never fetches a long-distance (_LD) feed', async () => {
    const fetchMock = stubFeeds();
    await fetchRenfeTrains();
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('_LD'))).toBe(false);
  });
});

describe('fetchRenfeSalidas', () => {
  it('returns the departures of a station with their platform and delay, on demand', async () => {
    const fetchMock = vi.fn(async () => json(salidas));
    vi.stubGlobal('fetch', fetchMock);
    const rows = await fetchRenfeSalidas('renfe:65000');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/renfe/renfe-json-cutter/write/salidas/estacion/65000.json');
    expect(rows[0]).toMatchObject({ tripId: '4049X24035C2', line: 'C2', destination: 'Xàtiva', platform: '8', delaySec: 0 });
    expect(rows[2]).not.toHaveProperty('platform');
    expect(rows[2].delaySec).toBeNull(); // planned time only, no horaSalidaReal
  });

  it('returns the last good departures for 90 s after a failed ask, then an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(salidas)));
    const good = await fetchRenfeSalidas('65000');
    expect(good.length).toBeGreaterThan(0);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    vi.setSystemTime(NOW_MS + RENFE_CACHE_TTL_MS + 1);
    expect(await fetchRenfeSalidas('65000')).toEqual(good);
    vi.setSystemTime(NOW_MS + ROW_LIVE_MS + 1);
    expect(await fetchRenfeSalidas('65000')).toEqual([]);
  });

  it('resolves to an empty list when the feed fails or the id is not a digit string', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    expect(await fetchRenfeSalidas('65000')).toEqual([]);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchRenfeSalidas('../x')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchRenfeSalidas cache', () => {
  it('serves a station from a 30 s cache and shares one in-flight request', async () => {
    const fetchMock = vi.fn(async () => json(salidas));
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([fetchRenfeSalidas('65000'), fetchRenfeSalidas('renfe:65000')]);
    await fetchRenfeSalidas('65000');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await fetchRenfeSalidas('65001');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW_MS + RENFE_CACHE_TTL_MS + 1);
    await fetchRenfeSalidas('65000');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not cache a failed answer', async () => {
    const fetchMock = vi.fn(async () => new Response('x', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchRenfeSalidas('65000');
    await fetchRenfeSalidas('65000');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('trainNumber', () => {
  it('reads the train number of a Cercanias and of a regional tripId', () => {
    expect(trainNumber('4049X24037C2')).toBe('24037');
    expect(trainNumber('5149X77524R4')).toBe('77524');
    expect(trainNumber('1440412026-12-15')).toBe('14404');
    expect(trainNumber('nope')).toBeNull();
    expect(trainNumber(undefined)).toBeNull();
  });

  it('joins live fixture trains to a bundled departure by train number', async () => {
    stubFeeds();
    const trains = await fetchRenfeTrains();
    const bundled = new Set(Object.values(timetables).flatMap((l) => Object.values(l.numbers ?? {}).flatMap((m) => Object.values(m).flat())).flatMap((n) => n.replace(/R/g, '').split('|')));
    const id = '4049X24037C2';
    expect(trains.some((t) => t.tripId === id)).toBe(true);
    expect(bundled.has(trainNumber(id))).toBe(true);
  });
});

describe('VALENCIA_BOX', () => {
  it('stays the Cercanias stations box plus the 0.02 degree margin', async () => {
    const { default: stations } = await import('../data/renfe/stations.json');
    const near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(0.001);
    near(VALENCIA_BOX.minLat, Math.min(...stations.map((s) => s.lat)) - 0.02);
    near(VALENCIA_BOX.maxLat, Math.max(...stations.map((s) => s.lat)) + 0.02);
    near(VALENCIA_BOX.minLon, Math.min(...stations.map((s) => s.lon)) - 0.02);
    near(VALENCIA_BOX.maxLon, Math.max(...stations.map((s) => s.lon)) + 0.02);
  });
});
