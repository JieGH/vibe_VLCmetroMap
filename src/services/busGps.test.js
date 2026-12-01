import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getLineGps, matchesDirection, clearBusGps, busGpsRefusal } from './busGps';
import { getApiHealth, getRecentRequestCount } from '../utils/diagnostics';

const NOW = Date.UTC(2026, 10, 30, 14, 34, 31); // winter: Madrid is UTC+1

const bus = (fixAgeMs, { label = 3600000, now = NOW, linea = '16', trayecto = 'Sant Isidre - Vinalesa', lonLat = [-0.37, 39.47] } = {}) => ({
  type: 'Feature',
  properties: { gid: 1, linea, trayecto, fecha: now - fixAgeMs + label },
  geometry: { type: 'Point', coordinates: lonLat },
});
const reply = (features, { date = true, now = NOW, status = 200 } = {}) => ({
  ok: status < 300,
  status,
  headers: new Headers(date ? { date: new Date(now).toUTCString() } : {}),
  text: async () => JSON.stringify({ type: 'FeatureCollection', features }),
});
const send = (...args) => vi.fn(async () => reply(...args));
const fiveBuses = () => [20000, 25000, 30000, 35000, 40000].map((age) => bus(age));

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); clearBusGps(); });
afterEach(() => { vi.useRealTimers(); clearBusGps(); });

describe('getLineGps', () => {
  it('returns lonLat, trayecto and the fix time in the device clock', async () => {
    const fetchFn = send([bus(20000, { lonLat: [-0.3745, 39.4708] })]);
    expect(await getLineGps('16', { fetchFn })).toEqual([{ lonLat: [-0.3745, 39.4708], trayecto: 'Sant Isidre - Vinalesa', fixTimeMs: NOW - 20000 }]);
  });

  it('reads a +1 h label, a true-UTC label and a summer label the same', async () => {
    for (const [label, now] of [[3600000, NOW], [0, NOW], [7200000, Date.UTC(2027, 5, 15, 10, 0, 0)]]) {
      clearBusGps();
      vi.setSystemTime(now);
      const [fix] = await getLineGps('16', { fetchFn: send([bus(20000, { label, now })], { now }) });
      expect(now - fix.fixTimeMs).toBe(20000);
    }
  });

  it('without a Date header and a device clock far ahead, the fix reads old: GPS is lost, never shown stale as live', async () => {
    vi.setSystemTime(NOW + 600000);
    const [fix] = await getLineGps('16', { fetchFn: send([bus(20000)], { date: false }) });
    expect(Date.now() - fix.fixTimeMs).toBe(620000);
  });

  it('without a Date header and a device clock behind, the freshest fix is taken as 18 s old', async () => {
    vi.setSystemTime(NOW - 600000);
    const [fix] = await getLineGps('16', { fetchFn: send([bus(20000)], { date: false }) });
    expect(Date.now() - fix.fixTimeMs).toBe(18000);
  });

  it('a feed that does not change keeps getting older, whatever the device clock says', async () => {
    vi.setSystemTime(NOW - 600000);
    await getLineGps('16', { fetchFn: send([bus(20000)], { date: false }) });
    vi.setSystemTime(NOW - 600000 + 31000); // the same rows, 31 s later
    const [fix] = await getLineGps('16', { fetchFn: send([bus(20000)], { date: false, now: NOW }) });
    expect(Date.now() - fix.fixTimeMs).toBe(49000);
  });

  it('ages are per row: one frozen bus keeps ageing while another reports', async () => {
    vi.setSystemTime(NOW - 600000);
    const a = (age) => bus(age, { lonLat: [-0.37, 39.47] });
    const b = (age) => bus(age, { lonLat: [-0.38, 39.48] });
    await getLineGps('16', { fetchFn: send([a(20000), b(25000)], { date: false }) });
    vi.setSystemTime(NOW - 600000 + 31000);
    const next = await getLineGps('16', { fetchFn: send([a(20000), b(-5000)], { date: false }) }); // b has a new fix 5 s after the first answer
    const age = (lon) => Date.now() - next.find((f) => f.lonLat[0] === lon).fixTimeMs;
    expect(age(-0.37)).toBe(49000);
    expect(age(-0.38)).toBeLessThan(25000);
  });

  it('without a Date header and a sound device clock, uses the device clock', async () => {
    vi.setSystemTime(NOW + 5000);
    const [fix] = await getLineGps('16', { fetchFn: send([bus(20000)], { date: false }) });
    expect(Date.now() - fix.fixTimeMs).toBe(25000);
  });

  it('asks the city layer for the one line, with a plain where clause', async () => {
    const fetchFn = send([]);
    await getLineGps('C2', { fetchFn });
    const [url] = fetchFn.mock.calls[0];
    expect(url).toContain('geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query');
    expect(decodeURIComponent(url)).toContain("where=linea='C2'");
    expect(url).toContain('f=geoJSON');
  });

  it('sends nothing for a line that is not letters and digits, 4 at most', async () => {
    const fetchFn = send([]);
    for (const line of ["19' OR 1=1", '', 'ABCDE', 'a b', '1;2', null, undefined]) expect(await getLineGps(line, { fetchFn })).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
    await getLineGps('N1', { fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('ignores other lines and rows without a time or a place', async () => {
    const rows = [bus(20000, { linea: '6' }), { ...bus(20000), properties: { linea: '16', trayecto: 'A - B', fecha: null } }, { ...bus(20000), geometry: null }, bus(20000)];
    expect(await getLineGps('16', { fetchFn: send(rows) })).toHaveLength(1);
  });

  it('answers from memory until 1 s before the 30 s poll, then asks again (F5)', async () => {
    const fetchFn = send(fiveBuses());
    await getLineGps('16', { fetchFn });
    vi.advanceTimersByTime(28999);
    await getLineGps('16', { fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await getLineGps('16', { fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('a 30 s poll that runs 1 ms early is not skipped: 2 requests a minute, not 1 (F5)', async () => {
    const fetchFn = send(fiveBuses());
    await getLineGps('16', { fetchFn });
    for (let k = 1; k < 8; k += 1) {
      vi.advanceTimersByTime(29999);
      await getLineGps('16', { fetchFn });
    }
    expect(fetchFn).toHaveBeenCalledTimes(8);
  });

  it('never more than 2 requests a minute in steady state, with jitter', async () => {
    const fetchFn = send(fiveBuses());
    for (let k = 0; k < 20; k += 1) { // polls every 30 s, 0 to 900 ms late
      await getLineGps('16', { fetchFn });
      vi.advanceTimersByTime(30000 + (k * 137) % 900);
    }
    expect(fetchFn).toHaveBeenCalledTimes(20); // one per poll: nothing extra
  });

  it('keeps the ages growing while it answers from memory', async () => {
    await getLineGps('16', { fetchFn: send([bus(20000)]) });
    vi.advanceTimersByTime(10000);
    const [fix] = await getLineGps('16', { fetchFn: send([]) });
    expect(Date.now() - fix.fixTimeMs).toBe(30000);
  });

  it('shares one request between callers at the same time', async () => {
    const fetchFn = send(fiveBuses());
    const [a, b] = await Promise.all([getLineGps('16', { fetchFn }), getLineGps('16', { fetchFn })]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
  });

  it('sends one request per 29 s at most (the 30 s poll less 1 s of slack) even when every one fails', async () => {
    const fetchFn = vi.fn(async () => { throw new Error('offline'); });
    for (let s = 0; s < 120; s += 1) { await getLineGps('16', { fetchFn }); vi.advanceTimersByTime(1000); }
    expect(fetchFn).toHaveBeenCalledTimes(5); // 0, 29, 58, 87, 116 s
  });

  describe('partial and empty answers', () => {
    const next = async (features) => { vi.advanceTimersByTime(30001); return getLineGps('16', { fetchFn: send(features) }); };

    it('keeps the last good snapshot when under half the buses come back', async () => {
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      expect(await next([bus(20000)])).toHaveLength(5);
      expect(await next([bus(20000), bus(21000)])).toHaveLength(5);
      expect(await next([bus(20000), bus(21000), bus(22000)])).toHaveLength(3);
    });

    it('keeps the last good snapshot on an empty answer, and still waits 30 s for the next request', async () => {
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      const fetchFn = send([]);
      vi.advanceTimersByTime(30001);
      expect(await getLineGps('16', { fetchFn })).toHaveLength(5);
      await getLineGps('16', { fetchFn });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('takes a partial answer once the last good snapshot is over 3 min old', async () => {
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      vi.advanceTimersByTime(180001);
      expect(await getLineGps('16', { fetchFn: send([bus(20000)]) })).toHaveLength(1);
    });

    it('serves the snapshot for 3 min of failures, then nothing', async () => {
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      const down = vi.fn(async () => { throw new Error('offline'); });
      vi.advanceTimersByTime(120000);
      expect(await getLineGps('16', { fetchFn: down })).toHaveLength(5);
      vi.advanceTimersByTime(60001);
      expect(await getLineGps('16', { fetchFn: down })).toEqual([]);
    });

    it('returns nothing for an empty first answer, and takes the next real one', async () => {
      expect(await getLineGps('16', { fetchFn: send([]) })).toEqual([]);
      expect(await next(fiveBuses())).toHaveLength(5);
    });
  });

  describe('failures', () => {
    it('gives up after 4.5 s, also when the body never arrives', async () => {
      const fetchFn = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: () => new Promise(() => {}) }));
      const pending = getLineGps('16', { fetchFn });
      await vi.advanceTimersByTimeAsync(4499);
      let done = false;
      pending.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await pending).toEqual([]);
    });

    it('treats an ArcGIS error inside a 200 as a failure and serves the last good snapshot', async () => {
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      vi.advanceTimersByTime(30001);
      const fetchFn = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ error: { code: 400, message: 'Cannot perform query' } }) }));
      expect(await getLineGps('16', { fetchFn })).toHaveLength(5);
    });

    it('backs off after two blocked answers and clears on a good one', async () => {
      const blocked = vi.fn(async () => ({ ok: false, status: 403, headers: new Headers(), text: async () => 'no' }));
      await getLineGps('16', { fetchFn: blocked });
      vi.advanceTimersByTime(30001);
      await getLineGps('16', { fetchFn: blocked });
      expect(busGpsRefusal.isRefused()).toBe(true);
      blocked.mockClear();
      vi.advanceTimersByTime(30001);
      await getLineGps('16', { fetchFn: blocked }); // the first probe waits 30 s
      expect(blocked).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30001);
      await getLineGps('16', { fetchFn: blocked }); // the next waits 60 s
      expect(blocked).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60000);
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      expect(busGpsRefusal.isRefused()).toBe(false);
    });

    it('never touches the arrival diagnostics', async () => {
      const before = JSON.stringify(getApiHealth());
      await getLineGps('16', { fetchFn: vi.fn(async () => { throw new Error('offline'); }) });
      vi.advanceTimersByTime(30001);
      await getLineGps('16', { fetchFn: send(fiveBuses()) });
      expect(JSON.stringify(getApiHealth())).toBe(before);
      expect(getRecentRequestCount('bus')).toBe(0);
    });
  });
});

describe('matchesDirection', () => {
  it('compares the terminus after the last dash with the headsign', () => {
    expect(matchesDirection('Sant Isidre - Vinalesa', 'Vinalesa')).toBe(true);
    expect(matchesDirection('Poeta Querol - Sant Isidre', 'Vinalesa')).toBe(false);
    expect(matchesDirection('Pl. Espanya - Blasco Ibáñez', 'Blasco Ibanez')).toBe(true);
    expect(matchesDirection('Torrent - Torrent Av.', 'Torrent')).toBe(false); // strict (F0): a longer name is another terminus
  });

  it('reads a dash without spaces', () => {
    expect(matchesDirection('Sant Isidre-Vinalesa', 'Vinalesa')).toBe(true);
  });

  it('matches nothing when either side is empty', () => {
    expect(matchesDirection('', 'Vinalesa')).toBe(false);
    expect(matchesDirection('Sant Isidre - ', 'Vinalesa')).toBe(false);
    expect(matchesDirection('Sant Isidre - Vinalesa', '')).toBe(false);
    expect(matchesDirection(undefined, undefined)).toBe(false);
    expect(matchesDirection('- ', 'a')).toBe(false);
  });
});
