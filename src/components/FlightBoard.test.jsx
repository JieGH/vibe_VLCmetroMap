// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import FlightBoard from './FlightBoard';
import { setFlightBoardOff } from '../services/flightBoardOff';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

const NOW = Date.parse('2026-12-23T09:00:00Z'); // 10:00 in Madrid
const at = (hhmm, day = '2026-12-23') => Date.parse(`${day}T${hhmm}:00+01:00`);
const flight = (over) => ({
  no: 'VY1000', also: [], scheduled: at('10:30'), expected: null, delay: null, status: 'scheduled', iata: 'BCN', city: 'Barcelona',
  type: 'A320', terminal: null, gate: null, desks: null, belt: null, hall: null, ...over,
});
const board = (flights, over) => ({ checkedAt: new Date(NOW - 10_000).toISOString(), stale: false, flights, ...over });
const answer = (departures, arrivals = board([])) => ({ departures, arrivals });

let respond;
let onClose;
const mount = async () => {
  render(<I18nProvider><button>opener</button><FlightBoard onClose={onClose} /></I18nProvider>);
  await act(async () => {});
};
const departures = () => screen.getByRole('region', { name: 'Departures' });
const arrivals = () => screen.getByRole('region', { name: 'Arrivals' });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  onClose = vi.fn();
  respond = () => answer(board([flight()]));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => respond() })));
  act(() => setFlightBoardOff(false));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the rows', () => {
  it('show time, flight, city, gate and status of a departure, and belt for an arrival', async () => {
    respond = () => answer(board([flight({ gate: 'B12', status: 'boarding' })]), board([flight({ no: 'IB2000', city: 'Madrid', belt: '3', status: 'landed' })]));
    await mount();
    const row = within(departures()).getAllByRole('row')[1];
    ['10:30', 'VY1000', 'Barcelona', 'Gate B12', 'Boarding'].forEach((text) => expect(within(row).getByText(text)).toBeTruthy());
    const arrival = within(arrivals()).getAllByRole('row')[1];
    ['IB2000', 'Madrid', 'Belt 3', 'Landed'].forEach((text) => expect(within(arrival).getByText(text)).toBeTruthy());
  });

  it('shows Madrid time whatever the device zone, and the expected time when it differs', async () => {
    respond = () => answer(board([flight({ scheduled: Date.parse('2026-12-23T22:30:00Z'), expected: Date.parse('2026-12-23T22:50:00Z'), delay: 20, status: 'delayed' })]));
    await mount();
    const row = within(departures()).getAllByRole('row')[1];
    expect(within(row).getByText('23:30')).toBeTruthy();
    expect(row.textContent).toContain('23:50');
    expect(within(row).getByText('20 min late')).toBeTruthy();
  });

  it('shows the delay beside the status from 5 minutes, and both for a closed gate', async () => {
    respond = () => answer(board([
      flight({ no: 'FR994', status: 'closed', delay: 115, expected: at('12:25') }),
      flight({ no: 'VY2', status: 'ontime', delay: 4 }),
    ]));
    await mount();
    const [, closed, small] = within(departures()).getAllByRole('row');
    expect(within(closed).getByText('Gate closed')).toBeTruthy();
    expect(within(closed).getByText('115 min late')).toBeTruthy();
    expect(small.textContent).not.toMatch(/late/);
  });

  it('reads a cancelled flight as cancelled, with no delay and no expected time', async () => {
    respond = () => answer(board([flight({ no: 'LL2627', status: 'cancelled', delay: 1155, expected: at('14:00') })]));
    await mount();
    const row = within(departures()).getAllByRole('row')[1];
    expect(within(row).getByText('Cancelled')).toBeTruthy();
    expect(row.textContent).not.toMatch(/late|14:00/);
    expect(within(row).getByText('Barcelona').style.textDecoration).toBe('line-through');
  });

  it("puts tomorrow's flights under a heading", async () => {
    respond = () => answer(board([flight(), flight({ no: 'VY9', scheduled: at('06:10', '2026-12-24') })]));
    await mount();
    const heading = within(departures()).getByRole('heading', { name: 'Tomorrow, 24 December' });
    expect(heading).toBeTruthy();
    expect(within(departures()).getAllByRole('table')).toHaveLength(2);
  });

  it('shows the operator number with how many more, taking turns, and standing still with reduced motion', async () => {
    respond = () => answer(board([flight({ no: 'IB3000', also: ['VY5000', 'AA100'] })]));
    await mount();
    expect(screen.getByText('IB3000 +2')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText('VY5000 +2')).toBeTruthy();
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await mount();
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(screen.getByText('IB3000 +2')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('lets a flight leave between polls, without a new answer', async () => {
    respond = () => answer(board([flight({ no: 'GONE1', status: 'departed', expected: NOW + 5 * 60_000 })]));
    await mount();
    expect(screen.getByText('GONE1')).toBeTruthy();
    respond = () => { throw new Error('offline'); };
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    expect(screen.queryByText('GONE1')).toBeNull();
  });
});

describe('the states', () => {
  it('says loading until the first answer', async () => {
    let release;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => { release = r; })));
    await mount();
    expect(screen.getByText('Loading flights…')).toBeTruthy();
    await act(async () => { release({ ok: true, json: async () => respond() }); });
    expect(screen.queryByText('Loading flights…')).toBeNull();
  });

  it("says No data for a board with a link to Aena's own page, and the other board still works", async () => {
    respond = () => answer({ checkedAt: null, flights: null });
    await mount();
    expect(within(departures()).getByText('No data for departures right now.')).toBeTruthy();
    const link = within(departures()).getByRole('link', { name: "See the flights on Aena's page" });
    expect(link.getAttribute('href')).toBe('https://www.aena.es/es/infovuelos.html');
    expect(within(arrivals()).getByText('No flights to show.')).toBeTruthy();
  });

  it('warns on a stale board with the time of its data', async () => {
    respond = () => answer(board([flight()], { stale: true, checkedAt: '2026-12-23T08:52:00Z' }));
    await mount();
    expect(within(departures()).getByRole('status').textContent).toContain('Data from 09:52. Aena has not answered since');
  });

  it('keeps the last answer without a connection, with its time, and drops it after 10 minutes', async () => {
    await mount();
    respond = () => { throw new Error('offline'); };
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('No connection. Showing the board from 09:59.')).toBeTruthy();
    expect(screen.getByText('VY1000')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(screen.queryByText('VY1000')).toBeNull();
    expect(screen.getByText('No connection and no recent flights to show.')).toBeTruthy();
  });

  it('shows a short message when the server has switched the board off', async () => {
    respond = () => ({ off: true });
    await mount();
    expect(screen.getByText('The flight board is not available right now.')).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('credits Aena and says the times are not official, and no one else', async () => {
    await mount();
    expect(screen.getByText('Flights: Aena. Times are not official.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/adsb/i);
  });

  it('is told in Spanish and Valencian too', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ca');
    respond = () => answer(board([flight({ status: 'closed', delay: 55 })]));
    await mount();
    expect(screen.getByText('Porta tancada')).toBeTruthy();
    expect(screen.getByText('55 min de retard')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tanca el panell de vols' })).toBeTruthy();
  });
});

describe('the dialog', () => {
  it('is named, takes the focus and closes with its button and with Escape', async () => {
    await mount();
    const dialog = screen.getByRole('dialog', { name: 'Valencia Airport flight board' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close the flight board' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('gives the focus back to what opened it', async () => {
    const { unmount } = render(<I18nProvider><button>opener</button></I18nProvider>);
    unmount();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    await mount();
    cleanup();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the focus inside the dialog', async () => {
    await mount();
    screen.getByText('opener').focus();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close the flight board' }));
  });

  it('has a Departures/Arrivals switch that opens on Departures', async () => {
    await mount();
    expect(screen.getByRole('button', { name: 'Departures' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Arrivals' }));
    expect(screen.getByRole('button', { name: 'Arrivals' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.fb-boards').dataset.dir).toBe('arrivals');
  });
});
