import { describe, it, expect, vi, beforeEach } from 'vitest';
import gtfs from '../../data/gtfs_expanded.json';
import paradas from '../../data/paradas_api.json';

vi.mock('../emtArrivalService', () => ({ fetchStopArrivals: vi.fn() }));
const { fetchMetrobusMock } = vi.hoisted(() => ({ fetchMetrobusMock: vi.fn() }));
vi.mock('../metrobusArrivalService', async (importOriginal) => ({ ...(await importOriginal()), fetchMetrobusArrivals: fetchMetrobusMock }));
vi.mock('../../data/metrobusData', async (importOriginal) => ({ ...(await importOriginal()), getMetrobusStops: async () => [{ stopCode: '777', lines: ['150', '161'] }] }));
vi.mock('../stationTimetableData', async (importOriginal) => { const real = await importOriginal(); return { ...real, loadRenfeTimetable: vi.fn(real.loadRenfeTimetable) }; });
vi.mock('../renfeLiveService', async (importOriginal) => ({ ...(await importOriginal()), fetchRenfeTrains: vi.fn(async () => []), fetchRenfeSalidas: vi.fn(async () => []) }));
const { renfeBoardRowsMock } = vi.hoisted(() => ({ renfeBoardRowsMock: vi.fn() }));
vi.mock('../renfeBoard', async (importOriginal) => ({ ...(await importOriginal()), renfeBoardRows: renfeBoardRowsMock }));
vi.mock('../arrivalStore', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, default: Object.assign(Object.create(real.default), { getStationArrivals: vi.fn() }) };
});

const { fetchLegArrivals, metroLiveId } = await import('./liveArrivals');
const { default: arrivalStore } = await import('../arrivalStore');
const { fetchStopArrivals } = await import('../emtArrivalService');
const { loadRenfeTimetable } = await import('../stationTimetableData');
const { getNetwork } = await vi.importActual('./index');

beforeEach(() => vi.clearAllMocks());

describe('Metro id mapping (GTFS stop_id -> paradas_api id, by station name)', () => {
  const gtfsIdOf = (name) => gtfs.features.find((f) => f.geometry.type === 'Point' && f.properties.name === name).properties.stop_id;

  it.each(['Ayora', 'Colón', 'Xàtiva'])('%s: the router stop maps to its paradas_api id, not to the GTFS id', async (name) => {
    const net = await getNetwork();
    const stop = net.stops.find((s) => s.mode === 'metro' && s.id === gtfsIdOf(name)); // the router's own stop
    expect(stop.name).toBe(name);
    const live = metroLiveId({ id: stop.id, name: stop.name });
    expect(live).toBe(paradas.find((p) => p.nombre === name).id);
    expect(String(live)).not.toBe(stop.id); // the two id spaces differ; using the GTFS id would ask for another station
  });
});

describe('fetchLegArrivals', () => {
  it('MetroBus: asks the MetroBus service (not EMT SAE) with the leg lines, rows keep the leg line name (161A -> 161)', async () => {
    fetchMetrobusMock.mockResolvedValue([{ line: '161', destination: 'Torrent', targetTimestamp: 5 * 60000, seenAt: 1 }]);
    const out = await fetchLegArrivals({ mode: 'metrobus', lines: ['161'], from: { id: '3460', name: 'Blasco' }, departures: [] }, (ms) => ms / 60000);
    expect(fetchMetrobusMock).toHaveBeenCalledWith('3460', { lines: ['161'] }); // stop 3460 is not in the snapshot with 161: falls back to the leg lines
    expect(fetchStopArrivals).not.toHaveBeenCalled();
    expect(out).toEqual([{ atMin: 5, line: '161', headsign: 'Torrent', targetMs: 5 * 60000, seenMs: 1 }]);
  });

  it('MetroBus: a row with the estimation\'s GPS position keeps it as lonLat (#210)', async () => {
    fetchMetrobusMock.mockResolvedValue([{ line: '161', destination: 'Torrent', targetTimestamp: 5 * 60000, seenAt: 1, latitude: 39.4, longitude: -0.4 }, { line: '161', destination: 'Torrent', targetTimestamp: 9 * 60000, seenAt: 1 }]);
    const out = await fetchLegArrivals({ mode: 'metrobus', lines: ['161'], from: { id: '3460', name: 'Blasco' }, departures: [] }, (ms) => ms / 60000);
    expect(out.map((r) => r.lonLat)).toEqual([[-0.4, 39.4], undefined]);
  });

  it('MetroBus: parses against the stop\'s full line list, so two Legs boarding one stop (150 and 161) are both re-timed', async () => {
    fetchMetrobusMock.mockResolvedValue([]);
    const at = (lines) => ({ mode: 'metrobus', lines, from: { id: '777', name: 'X' }, departures: [] });
    await fetchLegArrivals(at(['161']), (ms) => ms);
    await fetchLegArrivals(at(['150']), (ms) => ms);
    expect(fetchMetrobusMock).toHaveBeenNthCalledWith(1, '777', { lines: ['150', '161'] });
    expect(fetchMetrobusMock).toHaveBeenNthCalledWith(2, '777', { lines: ['150', '161'] });
  });

  const toMin = (ms) => ms / 60000;
  const dep = (line, headsign) => ({ atMin: 0, live: false, line, headsign });

  it('Metro: asks the Arrival Memory once, answers for every Line and direction of the stop, converts to service-day minutes', async () => {
    const leg = { mode: 'metro', lines: ['5', '7'], headsign: 'Aeroport', from: { id: '122', name: 'Ayora' }, departures: [dep('5', 'Aeroport'), dep('7', 'Torrent Avinguda')] };
    arrivalStore.getStationArrivals.mockResolvedValue([
      { line: '5', destination: 'Aeroport', targetTimestamp: 6 * 60000 },
      { line: '5', destination: 'Marítim-Serrería', targetTimestamp: 7 * 60000 },
      { line: '3', destination: 'Aeroport', targetTimestamp: 8 * 60000 },
      { line: '7', destination: 'Torrent Av.', targetTimestamp: 9 * 60000 },
    ]);
    const out = await fetchLegArrivals(leg, toMin);
    expect(arrivalStore.getStationArrivals).toHaveBeenCalledTimes(1);
    expect(arrivalStore.getStationArrivals).toHaveBeenCalledWith({ name: 'Ayora' });
    expect(out.map((d) => [d.line, d.atMin])).toEqual([['5', 6], ['5', 7], ['3', 8], ['7', 9]]);
  });

  it('Bus: one SAE call for the stop; the absolute target becomes a clock minute (a stale row is not re-anchored to now)', async () => {
    const leg = { mode: 'bus', lines: ['32'], headsign: 'Plaça de l\'Ajuntament', from: { id: '1503', name: 'x' }, departures: [dep('32', 'Plaça de l\'Ajuntament')] };
    fetchStopArrivals.mockResolvedValue([{ line: '32', destination: "Plaça de l'Ajuntament", dueSeconds: 300, targetTimestamp: 5 * 60000 }, { line: '81', destination: 'x', dueSeconds: 60, targetTimestamp: 60000 }]);
    const out = await fetchLegArrivals(leg, toMin);
    expect(fetchStopArrivals).toHaveBeenCalledWith('1503');
    expect(out.map((d) => [d.line, d.headsign])).toEqual([['32', "Plaça de l'Ajuntament"], ['81', 'x']]);
    expect(out.map((d) => d.atMin)).toEqual([5, 1]);
  });

  it('Bus: carries the response time of each row as seenMs, and only when the row has one', async () => {
    const leg = { mode: 'bus', lines: ['32'], headsign: 'x', from: { id: '1503', name: 'x' }, departures: [dep('32', 'x')] };
    fetchStopArrivals.mockResolvedValue([{ line: '32', destination: 'x', targetTimestamp: 5 * 60000, seenAt: 2 * 60000 }, { line: '32', destination: 'x', targetTimestamp: 9 * 60000 }]);
    const out = await fetchLegArrivals(leg, toMin);
    expect(out[0]).toMatchObject({ seenMs: 120000, targetMs: 5 * 60000 }); // the absolute target too: no round trip through minutes
    expect('seenMs' in out[1]).toBe(false);
    expect(out[1].targetMs).toBe(9 * 60000);
  });

  it('makes no request for a Metro stop that has no live id', async () => {
    const leg = { mode: 'metro', lines: ['5'], headsign: 'x', from: { id: '1', name: 'Nowhere' }, departures: [] };
    expect(await fetchLegArrivals(leg, toMin)).toEqual([]);
    expect(arrivalStore.getStationArrivals).not.toHaveBeenCalled();
  });

  it('Renfe: atMin is the row\'s exact minute, the seconds of "now" do not push it to the next minute (#279)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 50)); // 10:00:50, service-day minute 600
    vi.mocked(loadRenfeTimetable).mockResolvedValueOnce({});
    renfeBoardRowsMock.mockReturnValue([{ min: 690, live: true, number: '30716', line: 'C1', destination: 'Gandia' }]); // 11:30
    const leg = { mode: 'renfe', lines: ['C1'], from: { id: 'renfe:65000' }, departures: [] };
    const out = await fetchLegArrivals(leg, (ms) => ms / 60000 - new Date(2026, 11, 22).getTime() / 60000);
    vi.useRealTimers();
    expect(out[0].atMin).toBe(690);
  });
});
