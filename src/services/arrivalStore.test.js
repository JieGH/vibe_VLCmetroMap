import { describe, it, expect, vi, afterEach } from 'vitest';
import { arrivalStore, STATION_ID_MAP, MAJOR_STATIONS } from './arrivalStore';
import { isRowLive } from '../utils/liveRow';

// Ayora, Amistat and Aragó looked endpoint-less because their API ids (22, 23,
// 24) sit far below the 112-121 range the rest of the eastern L5/L7 stations
// use, so a sequential probe of that range never reached them. Confirmed live
// against the API and by correlating the same vehicle's timestamps across
// adjacent stations in both directions of travel (see issue #3).
describe('the eastern L5/L7 stations once thought to have no live endpoint', () => {
  it('resolves Ayora, Amistat and Aragó to their API ids', () => {
    expect(STATION_ID_MAP['Ayora']).toBe(22);
    expect(STATION_ID_MAP['Amistat']).toBe(23);
    expect(STATION_ID_MAP['Aragó']).toBe(24);
  });

  it('no longer reports a missing endpoint for these stations', () => {
    for (const name of ['Ayora', 'Amistat', 'Aragó']) {
      expect(arrivalStore.getStationApiId({ name })).not.toBeNull();
    }
  });

  it('persists and hydrates arrival memory to/from localStorage for unexpired predictions', () => {
    const originalWindow = global.window;
    const store = {};
    const mockStorage = {
      getItem: (k) => store[k] ?? null,
      setItem: (k, v) => { store[k] = String(v); },
      clear: () => { Object.keys(store).forEach(k => delete store[k]); },
    };
    global.window = { localStorage: mockStorage, sessionStorage: mockStorage };

    try {
      const futureTimestamp = Date.now() + 120_000;
      const testPayload = {
        arrivals: [{ line: '3', destination: 'Rafelbunyol', targetTimestamp: futureTimestamp }],
        timestamp: Date.now(),
      };
      arrivalStore.memory.set('22', testPayload);
      arrivalStore.persistToSessionStorage();

      const stored = mockStorage.getItem('metrovalencia_arrival_memory');
      expect(stored).toBeTruthy();
      expect(JSON.parse(stored)['22'].arrivals[0].destination).toBe('Rafelbunyol');

      // Clear memory and re-hydrate
      arrivalStore.memory.clear();
      expect(arrivalStore.memory.has('22')).toBe(false);
      arrivalStore.hydrateFromSessionStorage();
      expect(arrivalStore.memory.has('22')).toBe(true);
      expect(arrivalStore.memory.get('22').arrivals[0].destination).toBe('Rafelbunyol');
    } finally {
      global.window = originalWindow;
    }
  });
});

describe('arrivals restored from storage', () => {
  afterEach(() => { arrivalStore.memory.clear(); delete global.window; });
  // Restored now from a stored answer heard `ageSec` before; the train is due 2 min later, so the row is still shown.
  const restored = (ageSec) => {
    const now = Date.now();
    const raw = JSON.stringify({ 22: { stationId: 22, fetchedAt: now - ageSec * 1000, fetchError: null, arrivals: [{ line: '3', destination: 'Rafelbunyol', targetTimestamp: now + 120_000, isLive: true }] } });
    const storage = { getItem: () => raw, setItem: () => {} };
    global.window = { localStorage: storage, sessionStorage: storage };
    arrivalStore.memory.clear();
    arrivalStore.hydrateFromSessionStorage();
    return { rows: arrivalStore.getCachedArrivals({ apiId: 22 }, now).arrivals, now };
  };
  it('are live when heard under 90 s ago and not live when heard 91 s ago (ROW_LIVE_MS)', () => {
    const fresh = restored(89);
    expect(fresh.rows).toHaveLength(1);
    expect(isRowLive(fresh.rows[0], fresh.now)).toBe(true);
    const old = restored(91);
    expect(old.rows).toHaveLength(1);
    expect(isRowLive(old.rows[0], old.now)).toBe(false);
  });
});

describe('a 429 pause (#341)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); arrivalStore.memory.clear(); arrivalStore.inFlightRequests.clear(); arrivalStore.rateLimitedUntil = 0; arrivalStore.resetApiRefusal(); });
  it('sends no request for a station with no memory during the pause, and one after it', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
    arrivalStore.memory.clear(); arrivalStore.inFlightRequests.clear(); arrivalStore.rateLimitedUntil = 0; arrivalStore.resetApiRefusal();
    const f = vi.fn(async () => ({ ok: false, status: 429, headers: new Headers(), text: async () => '{}' }));
    vi.stubGlobal('fetch', f);
    await arrivalStore.getStationArrivals({ apiId: MAJOR_STATIONS[0].id, name: MAJOR_STATIONS[0].name });
    const before = f.mock.calls.length;
    const answer = await arrivalStore.getStationArrivals({ apiId: MAJOR_STATIONS[1].id, name: MAJOR_STATIONS[1].name });
    expect(f.mock.calls.length - before).toBe(0);
    expect(answer).toHaveLength(0);
    expect(answer.fetchError).toBe('arrivals.errors.rateLimited');
    vi.setSystemTime(Date.now() + 21000);
    arrivalStore.resetApiRefusal();
    await arrivalStore.getStationArrivals({ apiId: MAJOR_STATIONS[1].id, name: MAJOR_STATIONS[1].name });
    expect(f.mock.calls.length - before).toBe(1);
  });
});
