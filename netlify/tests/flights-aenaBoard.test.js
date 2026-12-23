import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { readBoard } from '../../server/flights/aenaBoard.js';

// Real rows of Aena's feed for VLC, read 2026-12-23 and cut down to the rows these tests need (fields unchanged).
const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const departures = fixture('aena-vlc-departures.json');
const arrivals = fixture('aena-vlc-arrivals.json');
// RECONSTRUCTED, not real: these two left Aena's feed. Values come from issue #303, the research note and the prototype's tests.
const reconstructed = fixture('aena-reconstructed.json');
const NOW = Date.UTC(2026, 11, 23, 12, 57);
const read = (rows, dir = 'S', now = NOW) => readBoard(rows, dir, now);
const by = (flights, no) => flights.find((f) => f.no === no);
const MIN = 60_000;

describe('reading real rows', () => {
  it('turns one row into a flight with Madrid time as epoch milliseconds and a language-free status', () => {
    const f = by(read(departures), 'FR4487');
    expect(f).toMatchObject({ scheduled: Date.UTC(2026, 11, 23, 11, 10), expected: Date.UTC(2026, 11, 23, 12, 10), delay: 60, status: 'departed',
      iata: 'PMO', city: 'Palermo / Punta Raisi', gate: '11', desks: '29-34', terminal: '1', type: 'B38M', icao: 'RYR' });
  });

  it('gives null for empty, "null" and missing values', () => {
    const f = by(read(departures), 'W47458');
    expect(f.gate).toBeNull();
    expect(f.belt).toBeNull();
    const [only] = read([{ ...departures[0], puertaSegunda: 'null', puertaPrimera: undefined, fechaEstimada: '', horaEstimada: undefined }]);
    expect(only.gate).toBeNull();
    expect(only.expected).toBe(only.scheduled);
    expect(only.delay).toBe(0);
  });

  it('takes the airline from codigosCompania when iataCompania is empty', () => {
    const rows = (n) => departures.filter((r) => r.numVuelo === n);
    expect(read(rows('9406'))[0]).toMatchObject({ icao: 'JAL', no: 'JL9406' });
    expect(read(rows('591'))[0]).toMatchObject({ icao: 'ASL', no: 'JU591' });
  });

  it('keeps an arrival\'s belt and hall, and an early arrival has a negative delay', () => {
    const f = by(read(arrivals, 'L'), 'EW9538');
    expect(f).toMatchObject({ belt: '4', hall: '3', status: 'landed', delay: -13 });
  });

  it('maps every status seen at VLC to a stable kind, not a label', () => {
    const kinds = Object.fromEntries([...read(departures), ...read(arrivals, 'L')].reverse().map((f) => [f.no, f.status])) // the first day wins;
    expect(kinds).toMatchObject({ FR642: 'boarding', FR7471A: 'lastcall', FR6892: 'delayed', LX2141: 'departed', VY1717: 'scheduled', FR7470: 'bags', FR2206: 'finished', FR5372: 'air', VY1003: 'ontime' });
  });

  it('sorts by scheduled time', () => {
    const t = read(departures).map((f) => f.scheduled);
    expect(t).toEqual([...t].sort((a, b) => a - b));
  });
});

describe('the airline', () => {
  it("is Aena's name for it, tidied, and missing when Aena sends none", () => {
    const flights = read(departures);
    expect(by(flights, 'FR4487').airline).toBe('Ryanair');
    expect(by(flights, 'W47458').airline).toBe('Wizz Air Malta'); // Aena adds its code: "Wizz Air Malta (WMT)"
    expect(flights.filter((f) => f.airline === null).length).toBeGreaterThan(0); // JL9406 comes with an empty name
  });
});

describe('codeshares', () => {
  it('merges rows with one scheduled time, expected time, airport and aircraft type under the first row', () => {
    const f = by(read(departures), 'IB2440');
    expect(f.also).toEqual(['VY5840']);
    expect(by(read(departures), 'VY5840')).toBeUndefined();
  });

  it('merges a real group of nine under one flight, whatever their gates', () => {
    const group = departures.filter((r) => r.horaProgramada === '17:55:00' && r.fecha === '23/12/2026');
    expect(group).toHaveLength(9);
    const flights = read(group);
    expect(flights).toHaveLength(1);
    expect(flights[0].also).toHaveLength(8);
  });

  it('does not merge by gate or belt', () => {
    const [a, b] = departures.filter((r) => r.numVuelo === '2440' || r.numVuelo === '5840');
    expect(read([a, { ...b, puertaPrimera: '99' }])).toHaveLength(1);
  });

  it('keeps W47458 and VY1003 to Santiago at 16:10 as two flights (two aircraft types)', () => {
    const flights = read(departures).filter((f) => f.iata === 'SCQ' && f.scheduled === Date.UTC(2026, 11, 23, 15, 10));
    expect(flights.map((f) => f.no).sort()).toEqual(['VY1003', 'W47458']);
    expect(by(flights, 'VY1003').also).toEqual(['IB5013']); // the real feed has Iberia's codeshare on the Vueling flight
  });

  it('never merges two rows of one airline, even with all else equal', () => {
    const [a] = departures;
    const flights = read([a, { ...a, numVuelo: '4488' }]);
    expect(flights.map((f) => f.no)).toEqual(['FR4487', 'FR4488']);
  });
});

describe('cancelled and late flights (reconstructed rows)', () => {
  it('LL2627 from Barcelona is cancelled, with neither delay nor expected time, although Aena sends a time a day later', () => {
    const f = read([reconstructed.find((r) => r.numVuelo === '2627')], 'S')[0];
    expect(f).toMatchObject({ no: 'LL2627', status: 'cancelled', delay: null, expected: null, scheduled: Date.UTC(2026, 11, 22, 17, 45) });
  });

  it('FR994 shows the closed gate and the 115 minute delay together', () => {
    const f = read([reconstructed.find((r) => r.numVuelo === '994')])[0];
    expect(f).toMatchObject({ status: 'closed', delay: 115, gate: '11' });
  });
});

describe('Madrid wall time', () => {
  const row = (fecha, hora) => ({ ...departures[0], fecha, horaProgramada: hora, fechaEstimada: fecha, horaEstimada: hora });
  const zones = ['UTC', 'America/Los_Angeles', 'Asia/Tokyo', 'Europe/Madrid'];
  const withZone = (tz, fn) => { const old = process.env.TZ; process.env.TZ = tz; try { return fn(); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; } };

  it.each(zones)('is right in winter and summer on machine zone %s', (tz) => {
    withZone(tz, () => {
      expect(read([row('23/12/2026', '10:45:00')])[0].scheduled).toBe(Date.UTC(2026, 11, 23, 9, 45));
      expect(read([row('01/07/2026', '10:45:00')])[0].scheduled).toBe(Date.UTC(2026, 6, 1, 8, 45));
    });
  });

  it.each(zones)('is right around the clock change in spring (2026-03-29, 02:00 to 03:00) on %s', (tz) => {
    withZone(tz, () => {
      expect(read([row('29/03/2026', '01:30:00')])[0].scheduled).toBe(Date.UTC(2026, 2, 29, 0, 30));
      expect(read([row('29/03/2026', '03:30:00')])[0].scheduled).toBe(Date.UTC(2026, 2, 29, 1, 30));
      expect(read([row('29/03/2026', '04:00:00')])[0].scheduled).toBe(Date.UTC(2026, 2, 29, 2, 0));
    });
  });

  it.each(zones)('is right around the clock change in autumn (2026-10-25, 03:00 to 02:00) on %s', (tz) => {
    withZone(tz, () => {
      expect(read([row('25/10/2026', '01:30:00')])[0].scheduled).toBe(Date.UTC(2026, 9, 24, 23, 30));
      expect(read([row('25/10/2026', '03:30:00')])[0].scheduled).toBe(Date.UTC(2026, 9, 25, 2, 30));
    });
  });

  it('chooses between the two 02:30 of the autumn night by the clock, and the expected time after the scheduled one', () => {
    const r = { ...row('25/10/2026', '02:30:00'), horaEstimada: '02:50:00' };
    const first = Date.UTC(2026, 9, 25, 0, 30); // 02:30 CEST
    const second = Date.UTC(2026, 9, 25, 1, 30); // 02:30 CET
    expect(read([r], 'S', first - 20 * MIN)[0]).toMatchObject({ scheduled: first, delay: 20 });
    expect(read([r], 'S', second - 20 * MIN)[0]).toMatchObject({ scheduled: second, delay: 20 });
  });
});

describe('CPU time (Cloudflare free plan: 10 ms a request)', () => {
  it('asks Intl a few times for a whole board, not once or more per row', async () => {
    vi.resetModules();
    const { readBoard: fresh } = await import('../../server/flights/aenaBoard.js');
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      const rows = (n) => Array.from({ length: n }, (_, i) => ({ ...departures[0], numVuelo: String(1000 + i), horaProgramada: `${String(8 + (i % 12)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00`, horaEstimada: '23:59:00' }));
      fresh(rows(20), 'S', NOW);
      const few = spy.mock.calls.length;
      spy.mockClear();
      fresh(rows(400), 'S', NOW + 1);
      expect(few).toBeGreaterThan(0);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(few); // the hours are remembered
      expect(few).toBeLessThan(40);
    } finally { spy.mockRestore(); }
  });
});

describe('what cannot be read', () => {
  afterEach(() => vi.restoreAllMocks());

  it('skips a row without a flight number or time, and gives an empty list for no rows or a non-list', () => {
    expect(read([{ ...departures[0], numVuelo: '' }, { ...departures[0], horaProgramada: 'null' }])).toEqual([]);
    expect(read({})).toEqual([]);
  });

  it('logs the rows it dropped once per read with their count, not once per row', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    read([{ ...departures[0], numVuelo: '' }, { ...departures[1], horaProgramada: 'null' }, { ...departures[2], numVuelo: null }, departures[3]]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].join(' ')).toMatch(/3/);
    read([departures[3]]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('shows an unknown code as scheduled and logs it once per code, not once per row per read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = [{ ...departures[0], estado: 'ZZZ' }, { ...departures[1], estado: 'ZZZ' }, { ...departures[2], estado: 'YYY' }];
    const flights = read(rows);
    expect(flights.every((f) => f.status === 'scheduled')).toBe(true);
    read(rows);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.map((c) => c.join(' ')).join(' ')).toMatch(/ZZZ[\s\S]*YYY/);
  });
});
