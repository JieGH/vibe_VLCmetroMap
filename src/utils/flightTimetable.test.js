// The airport timetable's plan, as the page reads it (#467, ADR-0032 decision 9). The fixture is real rows of Aena's long list, read 2026-12-28.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { readTimetable } from './flightTimetable.js';

const real = JSON.parse(fs.readFileSync('netlify/tests/fixtures/aena-vlc-timetable.json', 'utf8'));
const T0 = Date.parse('2026-12-28T10:46:00Z');
const read = (rows, direction = 'departures', now = T0) => readTimetable(JSON.stringify(rows), direction, now);
const dayOf = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit' }).format(ms);

afterEach(() => vi.restoreAllMocks());

describe('readTimetable', () => {
  it('keeps the plan only, also for a cancelled flight, with codeshares as one and two flights of one airline as two', () => {
    const flights = read(real.departures);
    expect(flights.map((f) => f.no)).toEqual(['FR1769', 'FR1686', 'FR1849', 'IB1084']);
    for (const f of flights) expect(Object.keys(f)).toEqual(['no', 'also', 'airline', 'scheduled', 'iata', 'city']);
    expect(flights[3]).toMatchObject({ also: ['BA1084', 'AV6176'], iata: 'MAD', scheduled: Date.parse('2026-12-29T06:05:00+01:00') });
  });

  it('takes a flight Aena lists twice, under two aircraft codes, once', () => {
    expect(read(real.twice).map((f) => [f.no, f.also])).toEqual([['FR5539', []], ['IB2383', ['QR6960', 'VY5783']]]);
  });

  it('keeps today and eight days by the calendar in Madrid, one more than the day sheet for a board left open past midnight', () => {
    const days = (now) => read(real.arrivals, 'arrivals', now).map((f) => dayOf(f.scheduled));
    expect(days(T0)).toEqual(['29/12', '29/12', '04/01', '05/01']);
    expect(days(Date.parse('2026-12-28T23:30:00Z'))).toEqual(['29/12', '29/12', '04/01', '05/01', '06/01']); // 00:30 on the 29th in Madrid
  });

  it('leaves yesterday out', () => {
    expect(read(real.departures, 'departures', Date.parse('2026-12-28T23:30:00Z')).map((f) => f.no)).toEqual(['IB1084']);
  });

  it.each([
    ['spring', '2027-03-27T23:30:00+01:00', ['27/03', '28/03', '29/03', '04/04', '05/04'], ['27/03', '28/03', '29/03', '04/04']],
    ['spring, a day later', '2027-03-29T00:30:00+02:00', ['28/03', '29/03', '06/04', '07/04'], ['29/03', '06/04']],
    ['autumn', '2027-10-31T00:30:00+02:00', ['30/10', '31/10', '01/11', '08/11', '09/11'], ['31/10', '01/11', '08/11']],
  ])('keeps the nine days on the %s clock change', (_, now, sent, kept) => {
    const rows = sent.map((d, i) => ({ ...real.departures[1], numVuelo: String(i), fecha: `${d}/2027` }));
    expect(read(rows, 'departures', Date.parse(now)).map((f) => dayOf(f.scheduled))).toEqual(kept);
  });

  it.each([
    ['not JSON', '<html></html>'],
    ['cut short', JSON.stringify(real.departures).slice(0, -20)],
    ['the answer for no data', '{"checkedAt":null,"flights":null}'],
    ['the off answer', '{"off":true}'],
    ['an empty list', '[]'],
    ['a list with none of the days', JSON.stringify([{ ...real.departures[0], fecha: '01/03/2027' }])],
    ['a list with no readable row', '[null,{"fecha":"28/12/2026"}]'],
  ])('gives no data for %s', (_, body) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readTimetable(body, 'departures', T0)).toBeNull();
  });
});
