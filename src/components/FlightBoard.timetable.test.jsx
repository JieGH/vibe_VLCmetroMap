// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY, useTranslation } from '../i18n';
import FlightBoard from './FlightBoard';
import BoardSheet from './BoardSheet';
import { setFlightBoardOff } from '../services/flightBoardOff';
import { FLIGHT_BACK } from '../utils/flightBoard';
import { reportUsage } from '../utils/telemetry';

globalThis.ResizeObserver = class { observe() {} disconnect() {} };
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('../utils/telemetry', () => ({ reportUsage: vi.fn() }));

const NOW = Date.parse('2026-12-28T09:00:00Z'); // 10:00 in Madrid
let seq = 0;
// A row of Aena's long list.
const row = (fecha, hora, over) => ({
  numVuelo: String(1000 + (seq += 1)), iataCompania: 'FR', nombreCompania: 'Ryanair', fecha, horaProgramada: `${hora}:00`, fechaEstimada: fecha, horaEstimada: `${hora}:00`,
  iataOtro: 'BCN', ciudadIataOtro: 'BARCELONA', estado: 'SCH', tipoAeronave: '738', ...over,
});

let timetables; // per direction: an array of rows, a string (the body) or an Error
let live;
let onClose;
const Sheet = () => { const { t } = useTranslation(); return <BoardSheet onClose={onClose} className="flight-board" label={t('flights.name')} title={t('flights.title')} closeLabel={t('flights.close')}><FlightBoard theme="dark" /></BoardSheet>; };
const mount = async () => {
  render(<I18nProvider><Sheet /></I18nProvider>);
  await act(async () => {});
};
const tab = async (name) => { fireEvent.click(screen.getByRole('tab', { name })); await act(async () => {}); };
const openTimetable = () => tab('Timetable');
const list = (name = /^(Departures|Arrivals)$/) => screen.queryByRole('table', { name });
const numbers = () => [...(list()?.querySelectorAll('[data-tt-row] .board-row td:first-child div:nth-child(2) span:first-child') ?? [])].map((s) => s.textContent);
const timetableCalls = () => fetch.mock.calls.map(([url]) => String(url)).filter((u) => u.includes('flight-timetable'));
const escape = async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); await act(() => vi.advanceTimersByTimeAsync(280)); };
const back = async () => { let free; act(() => { free = window.dispatchEvent(new Event(FLIGHT_BACK, { cancelable: true })); }); await act(async () => {}); return free; };
const type = (text) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search flights' }), { target: { value: text } });
const day = async (n) => {
  fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`${n}$`) }));
  fireEvent.click([...dialog.querySelectorAll('button')].at(-1));
  await act(async () => {});
};

beforeEach(() => {
  seq = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  onClose = vi.fn();
  live = { departures: [], arrivals: [] };
  timetables = {
    departures: [row('28/12/2026', '09:00', { numVuelo: '1' }), row('28/12/2026', '11:00', { numVuelo: '2' }), row('29/12/2026', '08:00', { numVuelo: '3' })],
    arrivals: [row('28/12/2026', '12:00', { numVuelo: '9', iataOtro: 'MAD', ciudadIataOtro: 'MADRID' })],
  };
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = new URL(url, 'https://x.test');
    if (u.pathname === '/api/flights') {
      return { ok: true, json: async () => ({ departures: { checkedAt: new Date(NOW).toISOString(), stale: false, flights: live.departures }, arrivals: { checkedAt: new Date(NOW).toISOString(), stale: false, flights: live.arrivals } }) };
    }
    const body = timetables[u.searchParams.get('direction')];
    if (body instanceof Error) throw body;
    return { ok: true, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  }));
  act(() => setFlightBoardOff(false));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('the Timetable tab of the airport', () => {
  it('is the third tab, and the board opens on Departures', async () => {
    await mount();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Departures', 'Arrivals', 'Timetable']);
    expect(screen.getByRole('tab', { name: 'Departures' }).getAttribute('aria-selected')).toBe('true');
  });

  it('lets the switch be touched down to the edge of the bar, not into the first row', async () => {
    await mount();
    await openTimetable();
    for (const button of within(screen.getByRole('group', { name: 'Board to show' })).getAllByRole('button')) expect(button.style.getPropertyValue('--hit-b')).toBe('-7px');
  });

  it('requests nothing before the tab opens, then once per direction, and sends the usage event', async () => {
    await mount();
    expect(timetableCalls()).toEqual([]);
    await openTimetable();
    await tab('Departures');
    await openTimetable();
    expect(timetableCalls()).toEqual(['/api/flight-timetable?direction=departures']);
    expect(reportUsage).toHaveBeenCalledWith('feature_open', { feature: 'timetable', name: 'VLC' });
    fireEvent.click(within(screen.getByRole('group', { name: 'Board to show' })).getByRole('button', { name: 'Arrivals' }));
    await act(async () => {});
    fireEvent.click(within(screen.getByRole('group', { name: 'Board to show' })).getByRole('button', { name: 'Departures' }));
    await act(async () => {});
    expect(timetableCalls()).toEqual(['/api/flight-timetable?direction=departures', '/api/flight-timetable?direction=arrivals']);
  });

  it('starts the switch on the list the user came from, under its own heading', async () => {
    await mount();
    await tab('Arrivals');
    await openTimetable();
    expect(within(list('Arrivals')).getAllByRole('columnheader')[0].textContent).toBe('From');
    expect(numbers()).toEqual(['FR9']);
  });

  it('shows Now and the stepper, no First or Last, and no word about trains', async () => {
    await mount();
    await openTimetable();
    expect(screen.getByRole('button', { name: 'Now' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /First|Last/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'Time' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/train/i);
    expect(screen.getByText(/Flights: Aena/)).toBeTruthy();
  });

  it('steps an hour, and keeps the focus on +1h at the last hour, where it does nothing', async () => {
    await mount();
    await openTimetable();
    const when = () => screen.getByRole('button', { name: 'Choose day and time' }).textContent;
    const fwd = screen.getByRole('button', { name: 'Forward 1 hour' });
    const start = when();
    fireEvent.click(fwd);
    expect(when()).not.toBe(start);
    fireEvent.click(screen.getByRole('button', { name: 'Back 1 hour' }));
    expect(when()).toBe(start);
    fwd.focus();
    for (let i = 0; i < 400 && fwd.getAttribute('aria-disabled') !== 'true'; i += 1) fireEvent.click(fwd);
    expect(fwd.getAttribute('aria-disabled')).toBe('true');
    const last = when();
    fireEvent.click(fwd);
    expect(when()).toBe(last);
    expect(document.activeElement).toBe(fwd);
  });

  it('lists the day with city, numbers and time, and a row does not open', async () => {
    timetables.departures = [row('28/12/2026', '11:00', { numVuelo: '2', codigosCompania: '' }), row('28/12/2026', '11:00', { numVuelo: '22', iataCompania: 'IB' })];
    await mount();
    await openTimetable();
    const [first] = list().querySelectorAll('.board-row');
    ['Barcelona', 'FR2 / IB22', '11:00'].forEach((s) => expect(first.textContent).toContain(s));
    expect(first.querySelector('img').getAttribute('src')).toBe('/airlines/FR.png');
    fireEvent.click(first);
    expect(within(first).queryByRole('button')).toBeNull();
    expect(document.querySelector('.fb-detail')).toBeNull();
  });

  it('puts a 00:05 flight first on its own calendar day, and counts the hours from 00', async () => {
    timetables.departures = [row('29/12/2026', '23:50', { numVuelo: '8' }), row('30/12/2026', '00:05', { numVuelo: '5' }), row('30/12/2026', '07:00', { numVuelo: '6' })];
    await mount();
    await openTimetable();
    await day(29);
    expect(numbers()).toEqual(['FR8']);
    await day(30);
    expect(numbers()).toEqual(['FR5', 'FR6']);
    fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
    const slider = screen.getByRole('slider', { name: 'Hour' });
    expect(slider.getAttribute('max')).toBe('23');
    fireEvent.change(slider, { target: { value: '0' } });
    expect([...screen.getByRole('dialog').querySelectorAll('button')].at(-1).textContent).toContain('00:00');
  });

  it('opens on Now by the clock in Madrid, also just after midnight', async () => {
    vi.setSystemTime(Date.parse('2026-12-28T23:30:00Z')); // 00:30 on the 29th
    await mount();
    await openTimetable();
    expect(screen.getByRole('button', { name: 'Choose day and time' }).textContent).toBe('Today · 00:30');
  });

  it.each([['2027-03-28', '28/03/2027'], ['2027-10-31', '31/10/2027']])('lists the %s clock-change day in time order, from its own midnight', async (iso, fecha) => {
    vi.setSystemTime(Date.parse(`${iso}T00:00:00+01:00`) - 3600_000 * 5);
    const before = `${String(Number(fecha.slice(0, 2)) - 1).padStart(2, '0')}${fecha.slice(2)}`;
    timetables.departures = [row(before, '23:55', { numVuelo: '1' }), row(fecha, '00:05', { numVuelo: '2' }), row(fecha, '01:30', { numVuelo: '3' }), row(fecha, '02:30', { numVuelo: '4' }), row(fecha, '23:55', { numVuelo: '5' })];
    await mount();
    await openTimetable();
    await day(Number(fecha.slice(0, 2)));
    expect(numbers()).toEqual(['FR2', 'FR3', 'FR4', 'FR5']);
    expect(list().textContent).toContain('00:05');
  });

  it('strikes through the flight the live list knows as cancelled, not tomorrow\'s with the same number', async () => {
    timetables.departures = [row('28/12/2026', '11:00', { numVuelo: '2' }), row('29/12/2026', '11:00', { numVuelo: '2' })];
    live.departures = [{ no: 'FR2', also: [], scheduled: Date.parse('2026-12-28T11:00:00+01:00'), expected: null, delay: null, status: 'cancelled', iata: 'BCN', city: 'Barcelona' }];
    await mount();
    await openTimetable();
    expect(list().textContent).toContain('Cancelled');
    expect(list().querySelector('.station-arrival-due div').style.textDecorationLine).toBe('line-through');
    await day(29);
    expect(list().textContent).not.toContain('Cancelled');
  });

  it('filters the chosen day, keeps the text over the tabs, and says when nothing matches', async () => {
    timetables.departures.push(row('28/12/2026', '13:00', { numVuelo: '4', iataOtro: 'ZRH', ciudadIataOtro: 'ZURICH', nombreCompania: 'Swiss' }));
    await mount();
    await openTimetable();
    type('zúrich');
    expect(numbers()).toEqual(['FR4']);
    type('fr 2');
    expect(numbers()).toEqual(['FR2']);
    await tab('Arrivals');
    await tab('Departures');
    expect(screen.getByRole('searchbox').value).toBe('fr 2');
    await openTimetable();
    expect(numbers()).toEqual(['FR2']);
    type('zzz');
    expect(screen.getByText('No flights match "zzz".')).toBeTruthy();
    expect(list()).toBeNull();
  });

  it.each([
    ['{"checkedAt":null,"flights":null}', 'No data for the timetable right now.'],
    [new Error('offline'), 'The timetable could not load.'],
  ])('says what is wrong for %s and leaves the other tabs working', async (body, message) => {
    timetables.departures = body;
    live.departures = [{ no: 'VY1', also: [], scheduled: NOW + 3600_000, expected: null, delay: null, status: 'scheduled', iata: 'BCN', city: 'Barcelona' }];
    await mount();
    await openTimetable();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Board to show' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(timetableCalls()).toHaveLength(1); // no retry storm
    await tab('Departures');
    expect(screen.getByRole('button', { name: /flight VY1 / })).toBeTruthy();
  });

  it('turns the whole board off when the Timetable answers {"off":true}', async () => {
    timetables.departures = '{"off":true}';
    await mount();
    await openTimetable();
    expect(screen.getByText('The flight board is not available right now.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Departures' })).toBeNull();
  });

  it('says it is loading', async () => {
    fetch.mockImplementation(() => new Promise(() => {}));
    await mount();
    await openTimetable();
    expect(screen.getByText('Loading the timetable…')).toBeTruthy();
  });

  it('keeps its tabs when the live board has no connection', async () => {
    const answer = fetch.getMockImplementation();
    fetch.mockImplementation(async (url) => { if (url === '/api/flights') throw new Error('offline'); return answer(url); });
    await mount();
    await openTimetable();
    expect(numbers()).toContain('FR2');
  });

  it.each([['Escape', escape], ['Android Back', back]])('%s closes the day sheet, then clears the search, then closes the board', async (name, press) => {
    await mount();
    await openTimetable();
    type('fr');
    fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
    await press();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('searchbox').value).toBe('fr');
    await press();
    expect(screen.getByRole('searchbox').value).toBe('');
    const free = await press();
    if (name === 'Android Back') expect(free).toBe(true); // the app closes the board
    else expect(onClose).toHaveBeenCalledTimes(1);
  });

  // In Chrome the listeners on window run in the order they were added, capture or not, so the board's runs before the day sheet's. jsdom runs capture first.
  it('closes only the day sheet with one Android Back in the order Chrome runs the listeners', async () => {
    ['addEventListener', 'removeEventListener'].forEach((method) => {
      const real = window[method].bind(window);
      vi.spyOn(window, method).mockImplementation((type, fn, options) => real(type, fn, type === FLIGHT_BACK ? false : options));
    });
    await mount();
    await openTimetable();
    type('fr');
    fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
    expect(await back()).toBe(false); // used
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('searchbox').value).toBe('fr');
    expect(await back()).toBe(false);
    expect(screen.getByRole('searchbox').value).toBe('');
    expect(await back()).toBe(true); // the app closes the board
  });
});
