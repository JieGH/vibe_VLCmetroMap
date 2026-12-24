import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { settle, HOLD_MS } from '../../server/flights/lagGuard.js';
import { readBoard } from '../../server/flights/aenaBoard.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-23T12:00:00Z');
const flight = (o = {}) => ({ no: 'FR1', also: [], scheduled: T0 + 60 * MIN, expected: T0 + 60 * MIN, delay: 0, status: 'ontime', gate: null, belt: null, desks: null, hall: null, terminal: '1', ...o });
// Feeds reads one a minute (or at `times`) and gives what the guard keeps after each.
const feed = (reads, times = reads.map((_, i) => T0 + i * MIN)) => {
  let kept = null;
  return reads.map((flights, i) => { kept = settle(kept, { at: times[i], flights }); return kept; });
};

describe('real sequences of 2026-12-23, read once a minute (fixture)', () => {
  const rec = JSON.parse(fs.readFileSync(new URL('./fixtures/aena-lag-sequence.json', import.meta.url), 'utf8'));
  const run = (type) => {
    const raw = rec.boards[type].map((r) => readBoard(r.rows, type, r.t));
    return { raw, kept: feed(raw, rec.boards[type].map((r) => r.t)) };
  };
  const changes = (seq) => seq.reduce((n, v, i) => n + (i && v !== seq[i - 1] ? 1 : 0), 0);
  const column = (list, field, no) => list.map((x) => (x.flights ?? x).find((f) => f.no === no)[field]);

  const hhmm = (list) => list.filter((s, i, a) => s !== a[i - 1]).map((t) => new Date(t).toISOString().slice(11, 16));

  it('departures: the status changes once (13 changes in the answers); an expected time lagged for 7 reads in a row gets through, as the hold is 5 minutes', () => {
    const { raw, kept } = run('S');
    expect(changes(column(raw, 'status', 'FR6892'))).toBe(13); // boarding <-> delayed, then last call <-> boarding
    expect(column(kept, 'status', 'FR6892').filter((s, i, a) => s !== a[i - 1])).toEqual(['boarding', 'lastcall']);
    expect(column(raw, 'expected', 'FR6892').filter((s, i, a) => s !== a[i - 1])).toHaveLength(6); // 5 changes
    expect(hhmm(column(kept, 'expected', 'FR6892'))).toEqual(['14:35', '14:37', '14:35', '14:37']); // 15:35 and 15:37 Madrid: the lag of minutes 3 to 9 is the limit
    expect(new Set(column(kept, 'gate', 'W46028'))).toEqual(new Set(['6']));
  });

  it('arrivals: air, approaching, landed, bags are shown in that order and never back; the new time shows at once', () => {
    const { raw, kept } = run('L');
    expect(changes(column(raw, 'status', 'W47475'))).toBe(9);
    expect(column(kept, 'status', 'W47475').filter((s, i, a) => s !== a[i - 1])).toEqual(['air', 'approaching', 'landed', 'bags']);
    // 15:05 is read once (new, shown at once: nobody can tell it is old), then 15:15 comes back and is held; 15:10 and 15:09 are new.
    expect(hhmm(column(kept, 'expected', 'W47475'))).toEqual(['14:15', '14:05', '14:10', '14:09']);
  });

  it('keeps no history for what never changed, so it stays small', () => {
    const { kept } = run('S');
    expect(Object.keys(kept.at(-1).history).length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(kept.at(-1).history).length).toBeLessThan(600);
  });
});

describe('IB2380 of 2026-12-23, an arrival read as on time and as cancelled in turn, with two codeshares (recording of #308)', () => {
  // The three rows of the 23:35 Málaga arrival, from the recording: IB2380, VY5780 and QR8074 are one flight. Only the fields the reader uses are kept.
  const row = (numVuelo, iata, icao, name, over) => ({
    numVuelo, iataAena: 'VLC', fecha: '23/12/2026', horaProgramada: '23:35:00', fechaEstimada: '23/12/2026', horaEstimada: '23:35:00', iataOtro: 'AGP', tipoVuelo: 'L',
    codigosCompania: `${iata},${icao},,${iata},${iata},${icao}`, terminal: '1', ciudadIataOtro: 'MALAGA-COSTA DEL SOL', compania: icao, iataCompania: iata, oaciCompania: icao, nombreCompania: name, ...over,
  });
  // INI with an AT76 and belt 4, then CAN with an AT75 and belt 1 (none for IB2380), as the recording's rows changed together.
  const board = (cancelled, rowOrder) => {
    const over = cancelled ? { estado: 'CAN', tipoAeronave: 'AT75', cintaPrimera: '1' } : { estado: 'INI', tipoAeronave: 'AT76', cintaPrimera: '4' };
    const rows = [row('2380', 'IB', 'IBE', 'Iberia', { ...over, codigosCompania: 'YW,ANE,,IB,ANE,IBE', ...(cancelled && { cintaPrimera: 'null' }) }), row('5780', 'VY', 'VLG', 'Vueling', over), row('8074', 'QR', 'QTR', 'Qatar Airways', over)];
    return rowOrder.map((i) => rows[i]);
  };
  it('stays one cancelled row from the first cancelled answer to the end, whatever the answer or the order of its rows', () => {
    // INI, then CAN 2 min later, INI 2 min after that, CAN 1 min after that (the recording's 1798065220690, ...340907 and ...400388), then CAN once a minute.
    const t0 = 1798065100690;
    const reads = [[0, 0, [0, 1, 2]], [120, 1, [0, 1, 2]], [240, 0, [2, 1, 0]], [300, 1, [1, 2, 0]], ...[1, 2, 3, 4, 5, 6, 7, 8].map((m) => [300 + m * 60, 1, [0, 1, 2]])];
    const kept = feed(reads.map(([, c, o]) => readBoard(board(Boolean(c), o), 'L', t0)), reads.map(([s]) => t0 + s * 1000));
    expect(kept[0].flights.map((f) => f.status)).toEqual(['ontime']);
    for (const k of kept.slice(1)) {
      expect(k.flights).toHaveLength(1);
      expect(k.flights[0]).toMatchObject({ status: 'cancelled', expected: null, delay: null });
      expect([k.flights[0].no, ...k.flights[0].also].sort()).toEqual(['IB2380', 'QR8074', 'VY5780']);
    }
  });
});

describe('settle', () => {
  it('shows a new gate, a new expected time, a new status and a cancellation at once', () => {
    const [, k] = feed([[flight({ gate: '6' })], [flight({ gate: '7', expected: T0 + 90 * MIN, delay: 30, status: 'delayed' })]]);
    expect(k.flights[0]).toMatchObject({ gate: '7', expected: T0 + 90 * MIN, delay: 30, status: 'delayed' });
    const [, c] = feed([[flight({ status: 'boarding' })], [flight({ status: 'cancelled', expected: null, delay: null })]]);
    expect(c.flights[0]).toMatchObject({ status: 'cancelled', expected: null });
  });

  it('a lagging answer does not take a flight back, whatever the field, for as long as the newer state keeps coming', () => {
    const a = flight({ gate: '6', status: 'ontime' });
    const b = flight({ gate: '7', status: 'boarding', expected: T0 + 70 * MIN, delay: 10 });
    const kept = feed([[a], [b], [a], [b], [a], [a], [b], [a], [a], [a], [b], [a]]); // a real board of Aena: one new state, an old one in half the reads
    for (const k of kept.slice(1)) expect(k.flights[0]).toMatchObject({ gate: '7', status: 'boarding', expected: T0 + 70 * MIN });
  });

  it('a real return appears after the hold, and not before', () => {
    const six = flight({ gate: '6' });
    const seven = flight({ gate: '7' });
    const times = [0, 1, 2, 3, 4, 5, 6, 7].map((m) => T0 + m * MIN);
    const kept = feed([[six], [seven], [six], [six], [six], [six], [six], [six]], times);
    expect(kept.map((k) => k.flights[0].gate)).toEqual(['6', '7', '7', '7', '7', '7', '7', '6']); // 6 is read without a break from minute 2: shown at minute 2 + 5
    expect(HOLD_MS).toBe(5 * MIN);
  });

  it('a delayed flight that is on time again, and a cancellation that is withdrawn, come back after the hold', () => {
    const late = flight({ status: 'delayed', expected: T0 + 90 * MIN, delay: 30 });
    const ok = flight({ status: 'ontime' });
    const times = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((m) => T0 + m * MIN);
    const kept = feed([[ok], [late], [ok], [ok], [ok], [ok], [ok], [ok], [ok]], times);
    expect(kept.map((k) => k.flights[0].status)).toEqual(['ontime', 'delayed', 'delayed', 'delayed', 'delayed', 'delayed', 'delayed', 'ontime', 'ontime']);
    const off = flight({ status: 'cancelled', expected: null, delay: null });
    const w = feed([[ok], [off], [ok], [ok], [ok], [ok], [ok], [ok]], times.slice(0, 8));
    expect(w.map((k) => k.flights[0].status)).toEqual(['ontime', 'cancelled', 'cancelled', 'cancelled', 'cancelled', 'cancelled', 'cancelled', 'ontime']);
    // a cancellation seen before and withdrawn is shown again at once
    const again = feed([[ok], [off], [ok], [ok], [ok], [ok], [ok], [ok], [off]], times);
    expect(again.at(-1).flights[0].status).toBe('cancelled');
  });

  it('an empty gate, belt or hall does not replace a known one within the hold; a new one does', () => {
    const kept = feed([[flight({ gate: '6', belt: '4' })], [flight({ gate: null, belt: '4' })], [flight({ gate: null, belt: null })], [flight({ gate: '8', belt: '4' })]]);
    expect(kept.map((k) => k.flights[0].gate)).toEqual(['6', '6', '6', '8']);
    expect(kept[2].flights[0].belt).toBe('4');
    const gone = feed([[flight({ gate: '6' })], [flight({ gate: null })], [flight({ gate: null })]], [T0, T0 + MIN, T0 + 7 * MIN]);
    expect(gone[2].flights[0].gate).toBe(null); // the gate really was cleared
  });

  it('the expected time and the delay move together, whichever answer they come from', () => {
    const on = flight({ status: 'ontime' });
    const late = flight({ status: 'ontime', expected: T0 + 90 * MIN, delay: 30 });
    const kept = feed([[on], [late], [on]]); // minute 2 is the older answer again: held, both fields
    expect(kept[1].flights[0]).toMatchObject({ expected: T0 + 90 * MIN, delay: 30 });
    expect(kept[2].flights[0]).toMatchObject({ expected: T0 + 90 * MIN, delay: 30 });
  });

  it('keeps fields apart: a gate of one answer and a status of another both show (two servers ahead for different fields)', () => {
    const base = flight({ gate: '6', status: 'ontime' });
    const kept = feed([[base], [flight({ gate: '7', status: 'ontime' })], [flight({ gate: '6', status: 'boarding' })]]);
    expect(kept[2].flights[0]).toMatchObject({ status: 'boarding', gate: '7' });
  });

  describe('a cold start', () => {
    it('shows the first answer as it is, even when it comes from the lagging server', () => {
      expect(feed([[flight({ gate: '6' })]])[0].flights[0].gate).toBe('6');
    });

    it('if the newer answer comes first and the lagging one next, the wrong state is shown at most the hold, and the true state is not locked out', () => {
      const truth = flight({ gate: '7' });
      const old = flight({ gate: '6' });
      const reads = [truth, old, truth, old, old, ...Array(8).fill(truth)].map((f) => [f]);
      const gates = feed(reads, reads.map((_, i) => T0 + i * MIN)).map((k) => k.flights[0].gate);
      // 6 is new to the guard and shown at minute 1; 7 comes back for good from minute 5 and is shown once it has been read for 5 minutes.
      expect(gates).toEqual(['7', '6', '6', '6', '6', '6', '6', '6', '6', '6', '7', '7', '7']);
    });

    it('starts again after a pause longer than the hold, so an old state does not hold back the new one', () => {
      const kept = feed([[flight({ gate: '6' })], [flight({ gate: '7' })], [flight({ gate: '6' })]], [T0, T0 + MIN, T0 + 20 * MIN]);
      expect(kept[2].flights[0].gate).toBe('6');
      expect(kept[2].history).toEqual({});
    });
  });

  describe('a flight missing from an answer', () => {
    const two = [flight(), flight({ no: 'FR2', scheduled: T0 + 80 * MIN, expected: T0 + 80 * MIN })];
    const times = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => T0 + m * MIN);

    it('does not blink when a lagging answer lacks it, and stays when a lagging answer still has it', () => {
      const kept = feed([two, [two[0]], two, [two[0]], two], times);
      for (const k of kept) expect(k.flights.map((f) => f.no)).toEqual(['FR1', 'FR2']);
    });

    it('leaves the board when it is missing from every answer for the hold, and is not brought back by a lagging answer', () => {
      const one = [two[0]];
      const kept = feed([two, one, one, one, one, one, one, two, one, two, two], [...times, T0 + 10 * MIN]);
      expect(kept[5].flights).toHaveLength(2); // missing for 4 minutes
      expect(kept[6].flights).toHaveLength(1); // 5 minutes: gone
      expect(kept[7].flights).toHaveLength(1); // a lagging answer has it again: not shown
      expect(kept[9].flights).toHaveLength(1);
      expect(kept[10].flights).toHaveLength(1);
    });

    it('a flight that is read without a break for the hold after it left is back', () => {
      const one = [two[0]];
      const reads = [two, one, one, one, one, one, one, two, two, two, two, two, two, two];
      const kept = feed(reads, reads.map((_, i) => T0 + i * MIN));
      expect(kept[11].flights).toHaveLength(1);
      expect(kept[12].flights).toHaveLength(2);
    });

    it('forgets what it learned about a flight that left half an hour ago', () => {
      const reads = [two, [two[0]], ...Array(40).fill([two[0]])];
      const kept = feed(reads, reads.map((_, i) => T0 + i * MIN));
      expect(kept.at(-1).history).toEqual({});
    });
  });

  it('never holds a diversion up: it ranks with a cancellation, and either shows at once when new', () => {
    const feedOne = (a, b) => feed([[flight({ status: a })], [flight({ status: b })]])[1].flights[0].status;
    expect(feedOne('cancelled', 'diverted')).toBe('diverted');
    expect(feedOne('diverted', 'cancelled')).toBe('cancelled');
    expect(feedOne('air', 'diverted')).toBe('diverted');
  });

  describe('of the time in which nobody read, only 90 s count towards a hold', () => {
    const six = flight({ gate: '6' });
    const seven = flight({ gate: '7' });
    it('shown 6, real 7 at minute 1, stale 6 at 2 and 3, nothing for 4 minutes, stale 6 at 7: it stays 7', () => {
      const at = [0, 1, 2, 3, 7].map((m) => T0 + m * MIN);
      expect(feed([[six], [seven], [six], [six], [six]], at).map((k) => k.flights[0].gate)).toEqual(['6', '7', '7', '7', '7']);
    });
    it('values already seen stay remembered after the pause, so the hold still applies', () => {
      const at = [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13].map((m) => T0 + m * MIN);
      const gates = feed([[six], [seven], [six], [six], [six], [six], [six], [six], [six], [six], [six]], at).map((k) => k.flights[0].gate);
      expect(gates.slice(0, 5)).toEqual(['6', '7', '7', '7', '7']);
      expect(gates[6]).toBe('7'); // minute 9: 1 min + 90 s of the pause + 2 min
      expect(gates[7]).toBe('6'); // minute 10
    });
    it.each([91, 120, 180, 240])('read only every %i s, a real step back still shows, and a flight that left leaves', (every) => {
      const two = flight({ no: 'FR2', scheduled: T0 + 80 * MIN, expected: T0 + 80 * MIN });
      const until = (first, then, done) => { // reads until the change shows
        const n = 12;
        const kept = feed([...first, ...Array(n).fill(then)], Array.from({ length: first.length + n }, (_, i) => T0 + i * every * 1000)).slice(first.length);
        return kept.findIndex((k) => done(k.flights)) + 1;
      };
      expect(until([[six], [seven]], [six], ([f]) => f.gate === '6')).toBeOneOf([4, 5]);
      expect(until([[flight({ status: 'cancelled' })]], [flight()], ([f]) => f.status === 'ontime')).toBeOneOf([4, 5]);
      expect(until([[six]], [flight()], ([f]) => f.gate === null)).toBeOneOf([4, 5]);
      expect(until([[flight(), two]], [flight()], (l) => l.length === 1)).toBeOneOf([4, 5]);
    });
    it('a flight missing from the answers is not counted as gone over a pause', () => {
      const one = flight();
      const two = flight({ no: 'FR2', scheduled: T0 + 80 * MIN, expected: T0 + 80 * MIN });
      const kept = feed([[one, two], [one], [one], [one]], [0, 1, 2, 7].map((m) => T0 + m * MIN));
      expect(kept[3].flights).toHaveLength(2);
    });
    it('a flight that came back after it left is not counted as read without a break over a pause', () => {
      const one = flight();
      const two = flight({ no: 'FR2', scheduled: T0 + 80 * MIN, expected: T0 + 80 * MIN });
      const reads = [[one, two], [one], [one], [one], [one], [one], [one], [one, two], [one, two], [one, two], [one, two]];
      const at = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13].map((m) => T0 + m * MIN);
      const kept = feed(reads, at);
      expect(kept[6].flights).toHaveLength(1);
      expect(kept[9].flights).toHaveLength(1); // 4 minutes of silence, then the second read of the return: not 5 minutes without a break
    });
  });

  it('a saved read of the older format, without history, starts fresh', () => {
    const old = { at: T0, flights: [flight({ gate: '6' })] };
    expect(() => settle(old, { at: T0 + MIN, flights: [flight({ gate: '7' })] })).not.toThrow();
    expect(settle(old, { at: T0 + MIN, flights: [flight({ gate: '7' })] })).toMatchObject({ flights: [{ gate: '7' }], history: {} });
  });

  it('never invents or loses a flight and keeps the order by scheduled time', () => {
    const f = [flight({ no: 'A', scheduled: T0 + 3 * MIN }), flight({ no: 'B', scheduled: T0 + MIN })];
    const kept = feed([f, f.slice().reverse()]);
    expect(kept[1].flights.map((x) => x.no)).toEqual(['B', 'A']);
  });
});
