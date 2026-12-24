import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import {
  fetchMetrobusArrivals,
  fetchMetrobusTimetable,
  matchMetrobusLine,
  clearMetrobusCache,
  getMetrobusCachedArrivals,
  getMetrobusLastFailure,
  metrobusRefusal,
  METROBUS_CACHE_TTL_MS,
  METROBUS_BASE_URL,
  METROBUS_TIMETABLE_TIMEOUT_MS,
  metrobusServiceEnded,
} from './metrobusArrivalService';
import { projectEmtArrivals } from './emtArrivalService';
import { getApiDiagnostics } from '../utils/diagnostics';

const sample = (f) => readFileSync(new URL(`../../docs/research/metrobus-samples/${f}`, import.meta.url), 'utf8');
const estimation = sample('estimation-stop-760.json');
const times = sample('times-stop-760-20261214.json');
const ok = (body) => ({ ok: true, status: 200, text: async () => body, headers: { get: () => null } });
const fail = (status, body = '') => ({ ok: false, status, text: async () => body, headers: { get: () => null } });
const NOW = new Date(2026, 11, 14, 22, 30, 0);
const LINES = ['170B', '161', '160B', '150', '160A', '170C']; // 161A and 150N are not in the list

beforeEach(() => {
  clearMetrobusCache();
  vi.restoreAllMocks();
});

describe('matchMetrobusLine', () => {
  it('prefers the exact short name, then drops the trailing letter, else keeps its own', () => {
    expect(matchMetrobusLine('170B', LINES)).toBe('170B');
    expect(matchMetrobusLine('161A', LINES)).toBe('161');
    expect(matchMetrobusLine('150N', LINES)).toBe('150');
    expect(matchMetrobusLine('999X', LINES)).toBe('999X');
  });
});

describe('estimations', () => {
  it('parses the real sample into rows with a target timestamp and coordinates', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    const rows = await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    expect(fetchFn.mock.calls[0][0]).toBe(`${METROBUS_BASE_URL}/estimacion/ocupacion/760`);
    const l161 = rows.filter((r) => r.line === '161');
    expect(l161.map((r) => r.minutes)).toEqual([1, 22]);
    expect(l161[0]).toMatchObject({
      dueSeconds: 60, isDue: true, isLive: true, vehicleId: 6313,
      targetTimestamp: NOW.getTime() + 60000, latitude: 39.46771, longitude: -0.394244,
    });
    expect(rows.map((r) => r.dueSeconds)).toEqual([...rows.map((r) => r.dueSeconds)].sort((a, b) => a - b));
  });

  it('keeps a row whose bus has no almex, without coordinates', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    const rows = await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    const noAlmex = rows.filter((r) => r.line === '150').find((r) => r.latitude === undefined);
    expect(noAlmex).toBeDefined();
    expect(noAlmex.longitude).toBeUndefined();
  });

  it('counts down from the target timestamp like EMT rows', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    const rows = await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    const later = projectEmtArrivals(rows, NOW.getTime() + 30000);
    expect(later.find((r) => r.line === '161').dueSeconds).toBe(30);
  });

  it('serves a second call inside the TTL from cache, with no second request', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(getMetrobusCachedArrivals('760')).not.toBeNull();
    expect(METROBUS_CACHE_TTL_MS).toBe(20000);
  });

  it('refetches once the TTL has passed', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    const spy = vi.spyOn(Date, 'now');
    spy.mockReturnValue(1_000_000);
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    spy.mockReturnValue(1_000_000 + METROBUS_CACHE_TTL_MS + 1);
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('deduplicates parallel calls into one request', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(estimation));
    await Promise.all([
      fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES }),
      fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES }),
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('files a failure under metrobus, not bus, and reports its kind', async () => {
    const fetchFn = vi.fn().mockResolvedValue(fail(500));
    const rows = await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    expect(rows).toEqual([]);
    expect(getMetrobusLastFailure('760')).toBe('server-error');
    expect(getApiDiagnostics().metrobus).toMatchObject({ kind: 'server-error' });
    expect(getApiDiagnostics().bus?.kind).not.toBe('server-error');
  });

  it('clears the failure on the next success', async () => {
    await fetchMetrobusArrivals('760', { fetchFn: vi.fn().mockResolvedValue(fail(500)), now: NOW, lines: LINES });
    await fetchMetrobusArrivals('760', { fetchFn: vi.fn().mockResolvedValue(ok(estimation)), now: NOW, lines: LINES });
    expect(getMetrobusLastFailure('760')).toBeNull();
  });

  it('backs off after repeated blocked answers from two stops, then serves the cache', async () => {
    const fetchFn = vi.fn().mockResolvedValue(fail(403));
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    await fetchMetrobusArrivals('761', { fetchFn, now: NOW, lines: LINES });
    expect(metrobusRefusal.isRefused()).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await fetchMetrobusArrivals('762', { fetchFn, now: NOW, lines: LINES });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(getMetrobusLastFailure('762')).toBe('blocked');
  });

  it('is independent of the EMT refusal tracker', async () => {
    const { emtRefusal } = await import('./emtArrivalService');
    const fetchFn = vi.fn().mockResolvedValue(fail(403));
    await fetchMetrobusArrivals('760', { fetchFn, now: NOW, lines: LINES });
    await fetchMetrobusArrivals('761', { fetchFn, now: NOW, lines: LINES });
    expect(emtRefusal.isRefused()).toBe(false);
  });
});

describe('timetable', () => {
  it('requests today\'s Service Day and maps hours 24 and 29 into the same day', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(times));
    const deps = await fetchMetrobusTimetable('760', { fetchFn, now: NOW });
    expect(fetchFn.mock.calls[0][0]).toBe(`${METROBUS_BASE_URL}/stops/code/760/times?date=20261214`);
    const mins = deps.map((d) => d.min);
    expect(mins).toEqual([...mins].sort((a, b) => a - b));
    expect(Math.max(...mins)).toBeGreaterThanOrEqual(29 * 60);
    expect(deps.some((d) => d.min >= 24 * 60 && d.min < 25 * 60)).toBe(true);
    expect(deps[0]).toMatchObject({ min: 5 * 60 + 20, line: '161', headsign: 'València' });
    expect(typeof deps[0].lineLast).toBe('number');
  });

  it('renames headsigns to the live spelling (#211)', async () => {
    const data = { 9: [{ minute: '00', route_short_name: '112A', stop_headsign: 'València (Ricardo Micó)' }, { minute: '05', route_short_name: '112A', stop_headsign: 'Other' }] };
    const deps = await fetchMetrobusTimetable('112', { fetchFn: vi.fn().mockResolvedValue(ok(JSON.stringify(data))), now: NOW });
    expect(deps.map((d) => d.headsign)).toEqual(['València', 'Other']);
  });

  it('ignores pickup_type (it is 1 at ordinary boarding stops)', async () => {
    const deps = await fetchMetrobusTimetable('760', { fetchFn: vi.fn().mockResolvedValue(ok(times)), now: NOW });
    const total = Object.values(JSON.parse(times)).flat().filter((r) => !r.isLastStop).length;
    expect(deps).toHaveLength(total);
  });

  it('uses the previous day before 04:00, as a Service Day does', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(times));
    await fetchMetrobusTimetable('760', { fetchFn, now: new Date(2026, 11, 15, 1, 30) });
    expect(fetchFn.mock.calls[0][0]).toMatch(/date=20261214$/);
  });

  it('caches per stop and day, and refetches for another day', async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok(times));
    await fetchMetrobusTimetable('760', { fetchFn, now: NOW });
    await fetchMetrobusTimetable('760', { fetchFn, now: NOW });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await fetchMetrobusTimetable('760', { fetchFn, now: new Date(2026, 11, 15, 12) });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('returns [] and records the failure kind when the call fails', async () => {
    const deps = await fetchMetrobusTimetable('760', { fetchFn: vi.fn().mockResolvedValue(fail(500)), now: NOW });
    expect(deps).toEqual([]);
    expect(getMetrobusLastFailure('760', 'times')).toBe('server-error');
    expect(getMetrobusLastFailure('760')).toBeNull();
  });
  // #203: a busy stop's timetable is ~98 KB, uncompressed, and the API took 5-8 s for it (stop 4083, 2026-12-15), longer than the 4.5 s estimation timeout.
  it('waits longer than the estimation timeout for a large timetable (stop 4083, 98 KB)', async () => {
    vi.useFakeTimers();
    try {
      const body = sample('times-stop-4083-20261215.json');
      const fetchFn = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => resolve(ok(body)), 8000);
      }));
      const pending = fetchMetrobusTimetable('4083', { fetchFn, now: new Date(2026, 11, 15, 12) });
      await vi.advanceTimersByTimeAsync(8000);
      const deps = await pending;
      expect(deps.length).toBeGreaterThan(250);
      expect(getMetrobusLastFailure('4083', 'times')).toBeNull();
      expect(METROBUS_TIMETABLE_TIMEOUT_MS).toBeGreaterThan(8000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('metrobusServiceEnded (#202)', () => {
  const d = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return { line: '161', min: h * 60 + m }; };
  const at = (h, m) => new Date(2026, 5, 15, h, m);
  it('is true after the last departure', () => expect(metrobusServiceEnded([d('22:10'), d('23:30')], at(23, 45))).toBe(true));
  it('is false while a departure is still ahead', () => expect(metrobusServiceEnded([d('22:10'), d('23:30')], at(23, 0))).toBe(false));
  it('is false 1 minute after the last departure and true after 11 (grace for a late last bus, #340)', () => {
    expect(metrobusServiceEnded([d('22:30')], at(22, 31))).toBe(false);
    expect(metrobusServiceEnded([d('22:30')], at(22, 41))).toBe(true);
  });
  it('is false for no departures', () => expect(metrobusServiceEnded([], at(3, 51))).toBe(false));
  it('counts hour keys past 24 as still ahead at 00:30', () => expect(metrobusServiceEnded([d('23:30'), d('25:10')], at(0, 30))).toBe(false));
});

describe('a cut or empty body is a failure, not an answer (#337)', () => {
  const cut = { ok: true, status: 200, headers: { get: () => null }, text: async () => { throw new TypeError('network error'); } };
  it('estimations: a body that dies keeps the previous rows and sets the failure', async () => {
    vi.useFakeTimers({ now: NOW });
    try {
      await fetchMetrobusArrivals('760', { fetchFn: async () => ok(estimation), lines: LINES, now: NOW });
      await vi.advanceTimersByTimeAsync(METROBUS_CACHE_TTL_MS + 1000);
      const rows = await fetchMetrobusArrivals('760', { fetchFn: async () => cut, lines: LINES });
      expect(rows.length).toBeGreaterThan(0);
      expect(getMetrobusLastFailure('760', 'est')).toBe('unreachable');
    } finally {
      vi.useRealTimers();
    }
  });
  it('timetable: a cut or empty body is not cached for the Service Day', async () => {
    expect(await fetchMetrobusTimetable('760', { fetchFn: async () => cut, now: NOW })).toEqual([]);
    expect(getMetrobusLastFailure('760', 'times')).toBe('unreachable');
    expect(await fetchMetrobusTimetable('760', { fetchFn: async () => ok(''), now: NOW })).toEqual([]);
    expect(getMetrobusLastFailure('760', 'times')).toBe('unreachable');
    const good = await fetchMetrobusTimetable('760', { fetchFn: async () => ok(times), now: NOW });
    expect(good.length).toBeGreaterThan(0);
  });
  it('[] and {} are valid answers', async () => {
    expect(await fetchMetrobusArrivals('760', { fetchFn: async () => ok('[]'), forceRefresh: true })).toEqual([]);
    expect(getMetrobusLastFailure('760', 'est')).toBeNull();
    expect(await fetchMetrobusTimetable('761', { fetchFn: async () => ok('{}'), now: NOW })).toEqual([]);
    expect(getMetrobusLastFailure('761', 'times')).toBeNull();
  });
});
