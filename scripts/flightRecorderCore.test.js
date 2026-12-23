import { describe, it, expect } from 'vitest';
import { rowKeys, diffBoard, replay, isOlder, readAircraft, detect, forget, track, closeSightings, openSightings, newReads, countRead, takeReads } from './flightRecorderCore.mjs';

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
    expect(diffBoard('S', prev, [])).toEqual({ odd: 'empty answer' });
    expect(diffBoard('S', prev, { error: 1 })).toEqual({ odd: 'not a list' });
    expect(diffBoard('S', prev, [row()])).toMatchObject({ odd: expect.stringMatching(/collapsed/), collapsed: true });
    expect(diffBoard('S', prev, [row()], 2).collapsed).toBe(true);
  });
  it('accepts a collapse after 3 consecutive ones, and the board is then only the new rows', () => {
    const prev = board(Array.from({ length: 30 }, (_, i) => row({ numVuelo: String(i) })));
    const d = diffBoard('S', prev, [row()], 3);
    expect(d.events.length).toBe(31);
    expect([...d.next.values()]).toEqual([row()]);
    expect(d.events.filter((e) => e.ev === 'gone').length).toBe(30);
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
  it('sees the ground flag change within 2 s at the same position', () => {
    const last = new Map();
    detect(last, read([ac({ alt_baro: 25 })], 1_000_000));
    expect(detect(last, read([ac({ alt_baro: 25 })], 1_001_000))).toEqual([]); // the same report again
    expect(detect(last, read([ac({ alt_baro: 'ground' })], 1_001_500))[0].ev).toBe('land');
  });
  it('does not pair reports that are minutes apart', () => {
    const last = new Map();
    detect(last, read([ac({ alt_baro: 200 })], 1_000_000));
    expect(detect(last, read([ac({ alt_baro: 'ground' })], 1_300_000))).toEqual([]);
  });
});

describe('readAircraft with garbage', () => {
  it('returns nothing for a non-list, no hex or no position', () => {
    for (const j of [null, undefined, 'x', 5, {}, { ac: 'x' }, { ac: { hex: 'a' } }]) expect(readAircraft(j, 1)).toEqual([]);
    const bad = [null, 7, [], {}, { hex: '', lat: 1, lon: 1 }, { hex: 'a' }, { hex: 'a', lat: '39', lon: 1 }, { hex: 'a', lat: 39, lon: null }];
    expect(readAircraft({ ac: bad }, 1)).toEqual([]);
    expect(readAircraft({ ac: [...bad, ac()] }, 1)).toHaveLength(1);
  });
});

describe('forget', () => {
  it('drops only aircraft not seen for more than 10 minutes', () => {
    const last = new Map([['old', { t: 0 }], ['edge', { t: 400_000 }], ['new', { t: 900_000 }]]);
    forget(last, 1_000_000);
    expect([...last.keys()]).toEqual(['edge', 'new']);
    forget(last, 1_000_000 + 400_001);
    expect([...last.keys()]).toEqual(['new']);
  });
});

describe('read counters', () => {
  it('counts ok and failed since the last beat and remembers the last good read', () => {
    const c = newReads(['aena', 'adsb']);
    countRead(c, 'aena', true, 100);
    countRead(c, 'aena', false, 200);
    countRead(c, 'adsb', false, 300);
    expect(takeReads(c)).toEqual({ aena: { ok: 1, failed: 1, lastOk: 100 }, adsb: { ok: 0, failed: 1, lastOk: null } });
    countRead(c, 'adsb', false, 400);
    expect(takeReads(c)).toEqual({ aena: { ok: 0, failed: 0, lastOk: 100 }, adsb: { ok: 0, failed: 1, lastOk: null } });
  });
});

describe('sightings', () => {
  it('keeps one position a minute and closes after a gap', () => {
    const open = new Map();
    for (let t = 0; t <= 150000; t += 15000) track(open, read([ac({ lat: 39.4 + t / 1e6 })], 1_000_000 + t));
    track(open, read([ac({ flight: null, hex: 'zzz' })], 1_000_000));
    expect(open.size).toBe(1);
    expect(closeSightings(open, 1_150_000)).toEqual([]);
    const [s] = closeSightings(open, 1_000_000 + 150000 + 6 * 60000);
    expect(s).toMatchObject({ ev: 'sighting', cs: 'VLG3581', n: 11, first: 999_700 });
    expect(s.pts.length).toBe(3);
    expect(open.size).toBe(0);
  });
  it('a parked transmitter keeps one position, and a sighting ends after 6 hours', () => {
    const open = new Map();
    const HOURS = 3600000;
    for (let t = 0; t <= 6 * HOURS; t += 60000) track(open, read([ac({ lat: 39.49 + (t % 120000 ? 0.0002 : 0) })], 1_000_000 + t));
    expect([...open.values()][0].pts).toHaveLength(1);
    expect(closeSightings(open, 1_000_000 + 6 * HOURS - 1000)).toEqual([]);
    expect(closeSightings(open, 1_000_000 + 6 * HOURS + 1000)).toHaveLength(1);
  });
  it('does not count a repeated report with a jittering time', () => {
    const open = new Map();
    track(open, read([ac()], 1_000_000));
    track(open, read([ac()], 1_001_000));
    track(open, read([ac({ lat: 39.5 })], 1_002_000));
    expect([...open.values()][0].n).toBe(2);
  });
  it('keeps the last report, and snapshots open sightings under the same id as the closing row', () => {
    const open = new Map();
    track(open, read([ac()], 1_000_000));
    track(open, read([ac({ lat: 39.5, lon: -0.4, alt_baro: 'ground', gs: 12 })], 1_015_000));
    const [snap] = openSightings(open, 1_020_000);
    expect(snap).toMatchObject({ ev: 'sighting', open: true, t: 1_020_000, n: 2, lastPos: [1_014_700, 39.5, -0.4, 0, 12] });
    expect(snap).not.toHaveProperty('lastPt');
    expect(open.size).toBe(1);
    const [fin] = closeSightings(open, 1_020_000, true);
    expect(fin.id).toBe(snap.id);
    expect(fin).not.toHaveProperty('open');
    expect(fin.lastPos).toEqual(snap.lastPos);
  });
  it('closes everything with force, and nothing recent without it', () => {
    const open = new Map();
    track(open, read([ac(), ac({ hex: 'def456', flight: 'RYR1' })], 1_000_000));
    expect(closeSightings(open, 1_001_000)).toEqual([]);
    expect(closeSightings(open, 1_001_000, true)).toHaveLength(2);
    expect(open.size).toBe(0);
  });
});
