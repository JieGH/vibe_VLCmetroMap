import { describe, it, expect } from 'vitest';
import { rowKeys, diffBoard, replay, isOlder, readAircraft, detect, track, closeSightings } from './flightRecorderCore.mjs';

const row = (o = {}) => ({ fecha: '23/12/2026', iataCompania: 'VY', numVuelo: '3581', horaProgramada: '10:00', iataOtro: 'BCN', estado: 'SCH', ...o });
const board = (rows) => diffBoard('S', new Map(), rows).next;

describe('aena row identity', () => {
  it('keeps codeshares, two dates and duplicates apart', () => {
    const k = rowKeys('S', [row(), row({ iataCompania: 'IB', numVuelo: '1' }), row({ fecha: '24/12/2026' }), row(), row()]);
    expect(new Set(k).size).toBe(5);
  });
});

describe('aena diff', () => {
  it('records the full row at first sight, then only the changed fields, then the end', () => {
    const first = diffBoard('S', new Map(), [row()]);
    expect(first.events).toEqual([expect.objectContaining({ ev: 'new', row: row() })]);
    const second = diffBoard('S', first.next, [row({ estado: 'EMB', puertaPrimera: 'B3' })]);
    expect(second.events).toEqual([{ ev: 'chg', type: 'S', key: expect.any(String), ch: { estado: ['SCH', 'EMB'], puertaPrimera: [null, 'B3'] } }]);
    expect(diffBoard('S', second.next, [row({ numVuelo: '9' })]).events.map((e) => e.ev)).toEqual(['new', 'gone']);
    expect(diffBoard('S', first.next, [row()]).events).toEqual([]);
  });
  it('never turns a failed or strange answer into disappearing rows', () => {
    const prev = board(Array.from({ length: 30 }, (_, i) => row({ numVuelo: String(i) })));
    expect(diffBoard('S', prev, []).odd).toBe('empty answer');
    expect(diffBoard('S', prev, { error: 1 }).odd).toBe('not a list');
    expect(diffBoard('S', prev, [row()]).odd).toMatch(/collapsed/);
    expect(diffBoard('S', prev, [row()], 3).events.length).toBe(31);
  });
  it('replays saved events into the same board', () => {
    const a = diffBoard('S', new Map(), [row(), row({ numVuelo: '2' })]);
    const b = diffBoard('S', a.next, [row({ estado: 'BOR', horaEstimada: '10:05' })]);
    expect(replay([...a.events, ...b.events])).toEqual(b.next);
    const c = diffBoard('S', b.next, [row()]); // a field that disappeared
    expect(replay([...a.events, ...b.events, ...c.events])).toEqual(c.next);
  });
  it('notes an older Last-Modified', () => {
    expect(isOlder('Wed, 23 Dec 2026 12:00:00 GMT', 'Wed, 23 Dec 2026 11:59:00 GMT')).toBe(true);
    expect(isOlder('Wed, 23 Dec 2026 12:00:00 GMT', 'Wed, 23 Dec 2026 12:00:00 GMT')).toBe(false);
    expect(isOlder(null, 'Wed, 23 Dec 2026 12:00:00 GMT')).toBe(false);
  });
});

const ac = (o = {}) => ({ hex: 'ABC123', flight: 'VLG3581 ', r: 'EC-XYZ', t: 'A320', lat: 39.49, lon: -0.48, alt_baro: 1500, gs: 140, seen_pos: 0.3, ...o });
const read = (list, now) => readAircraft({ ac: list }, now);

describe('adsb landings and takeoffs', () => {
  it('detects a landing from air to ground near the airport', () => {
    const last = new Map();
    expect(detect(last, read([ac({ alt_baro: 200 })], 1_000_000))).toEqual([]);
    const ev = detect(last, read([ac({ alt_baro: 'ground', gs: 90 })], 1_015_000));
    expect(ev).toEqual([expect.objectContaining({ ev: 'land', hex: 'abc123', cs: 'VLG3581', reg: 'EC-XYZ', type: 'A320', alt: 0, gs: 90 })]);
    expect(ev[0].t).toBe(1_015_000 - 300);
  });
  it('detects a takeoff, and ignores a repeated report and a far one', () => {
    const last = new Map();
    detect(last, read([ac({ alt_baro: 'ground' })], 1_000_000));
    expect(detect(last, read([ac({ alt_baro: 'ground' })], 1_000_000))).toEqual([]);
    expect(detect(last, read([ac({ alt_baro: 300 })], 1_015_000))[0].ev).toBe('takeoff');
    const far = new Map();
    detect(far, read([ac({ alt_baro: 5000, lat: 40.2 })], 1_000_000));
    expect(detect(far, read([ac({ alt_baro: 'ground', lat: 40.2 })], 1_015_000))).toEqual([]);
  });
  it('does not pair reports that are minutes apart', () => {
    const last = new Map();
    detect(last, read([ac({ alt_baro: 200 })], 1_000_000));
    expect(detect(last, read([ac({ alt_baro: 'ground' })], 1_300_000))).toEqual([]);
  });
});

describe('sightings', () => {
  it('keeps one position a minute and closes after a gap', () => {
    const open = new Map();
    for (let t = 0; t <= 150000; t += 15000) track(open, read([ac()], 1_000_000 + t));
    track(open, read([ac({ flight: null, hex: 'zzz' })], 1_000_000));
    expect(open.size).toBe(1);
    expect(closeSightings(open, 1_150_000)).toEqual([]);
    const [s] = closeSightings(open, 1_000_000 + 150000 + 6 * 60000);
    expect(s).toMatchObject({ ev: 'sighting', cs: 'VLG3581', n: 11, first: 999_700 });
    expect(s.pts.length).toBe(3);
    expect(open.size).toBe(0);
  });
});
