// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY, useTranslation } from '../i18n';
import FlightBoard from './FlightBoard';
import BoardSheet from './BoardSheet';
import { ViewPill } from './StationPanel';
import { ArrivalsHead } from './ArrivalsTableParts';
import { countdownHeat } from '../utils/countdownHeat';
import { setFlightBoardOff } from '../services/flightBoardOff';
import { airportName } from '../utils/airportNames';
import { FLIGHT_BACK } from '../utils/flightBoard';
import { delayText } from '../utils/delay';

// Row calls airportName on every render, so its calls count how many rows were drawn.
vi.mock('../utils/airportNames', async (orig) => { const m = await orig(); return { ...m, airportName: vi.fn(m.airportName) }; });

// jsdom has no layout and no ResizeObserver.
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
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
const Sheet = ({ theme }) => { const { t } = useTranslation(); return <BoardSheet onClose={onClose} className="flight-board" label={t('flights.name')} title={t('flights.title')} meta="VLC" closeLabel={t('flights.close')}><FlightBoard theme={theme} /></BoardSheet>; };
const mount = async (theme = 'dark') => {
  render(<I18nProvider><button>opener</button><Sheet theme={theme} /></I18nProvider>);
  await act(async () => {});
};
// One list is on screen at a time: the scroll area of the list the pill shows.
const departures = () => screen.getByRole('group', { name: 'Departures' });
const arrivals = () => screen.getByRole('group', { name: 'Arrivals' });
const onList = (no) => screen.queryByRole('button', { name: new RegExp(`flight ${no} `) });
const showTab = (name) => fireEvent.click(screen.getByRole('tab', { name }));
const dismissed = () => act(() => vi.advanceTimersByTimeAsync(280)); // the sheet leaves with an animation, then calls onClose
const rowsOf = (region) => [...region.querySelectorAll('tbody tr')];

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
  it.each([[59, '59 min'], [60, '1h'], [70, '1h 10m'], [130, '2h 10m']])('writes a delay of %i minutes as %s', (min, text) => expect(delayText(min)).toBe(text));

  it('show flight number, city, time, gate and status of a departure, and belt for an arrival', async () => {
    respond = () => answer(board([flight({ gate: 'B12', status: 'boarding' })]), board([flight({ no: 'IB2000', iata: 'MAD', city: 'Madrid-Barajas Adolfo Suárez', belt: '3', status: 'landed' })]));
    await mount();
    const [row] = rowsOf(departures());
    ['Barcelona', '10:30', 'VY1000', 'Gate B12', 'Boarding'].forEach((text) => expect(row.textContent).toContain(text));
    expect(within(row).getByText('VY1000').closest('[aria-hidden]')).toBeNull(); // the number is real text for a screen reader
    expect(within(row).getByText('VY1000').style.whiteSpace).toBe('nowrap');
    expect(within(row).getByText('Boarding').previousSibling.textContent).toBe('Gate B12'); // gate and status share line 2, the gate first
    showTab('Arrivals');
    const [arrival] = rowsOf(arrivals());
    ['Madrid', 'IB2000', 'Belt 3', 'Landed'].forEach((text) => expect(arrival.textContent).toContain(text));
  });

  it('shows the check-in desks before the gate from 3 hours to 60 minutes before the scheduled time, and not once boarding or cancelled', async () => {
    const f = (no, hhmm, over) => flight({ no, scheduled: at(hhmm), desks: '29-34', ...over });
    respond = () => answer(board([
      f('VY1', '11:00'), f('VY2', '11:01', { gate: '7', status: 'delayed', expected: at('12:30'), delay: 89 }), f('VY3', '12:00', { status: 'cancelled' }),
      f('VY4', '12:01', { status: 'boarding' }), f('VY5', '12:02', { desks: null }), f('VY6', '13:00'), f('VY7', '13:01'),
    ]));
    await mount();
    const rows = rowsOf(departures());
    expect(rows.map((r) => r.textContent.includes('Check-in'))).toEqual([false, true, false, false, false, true, false]);
    const desks = within(rows[1]).getByText('Check-in 29-34');
    expect(desks.style.background).toBe('var(--status-go-fill)');
    expect(desks.nextSibling.textContent).toBe('Gate 7');
  });

  it('puts the number badge beside the city, gate and status in line 2, and the expected time over the scheduled one with the delay', async () => {
    respond = () => answer(board([flight({ gate: '11 / 12', expected: at('10:51'), delay: 21, status: 'delayed' })]), board([flight({ belt: '3 / 2', status: 'landed' })]));
    await mount();
    const [row] = rowsOf(departures());
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['Airline', 'BarcelonaVY1000Gate 11 / 12Delayed', 'New time 10:51Scheduled 10:30 +21 min']);
    expect(row.textContent).not.toMatch(/→|…/);
    expect(within(row).getByText('Barcelona').nextSibling.textContent).toBe('VY1000'); // the badge follows the city on line 1
    showTab('Arrivals');
    const [arrival] = rowsOf(arrivals());
    expect(within(arrival).getAllByRole('cell')[1].textContent).toBe('BarcelonaVY1000Belt 3 / 2Landed');
    expect(within(arrival).getAllByRole('cell')[2].textContent).toBe('10:30'); // on time: one time, no second line
  });

  it('keeps the scheduled time, without a delay, for a difference of 1 to 4 minutes', async () => {
    respond = () => answer(board([flight({ expected: at('10:33'), delay: 3 })]));
    await mount();
    const [row] = rowsOf(departures());
    expect(within(row).getAllByRole('cell')[2].textContent).toBe('10:33Scheduled 10:30');
    expect(within(row).getByText('10:33').style.color).toBe('var(--text-primary)'); // a small change is no alarm
  });

  it('says New time before the expected time only from 5 minutes late, never when earlier, a little late, on time or cancelled', async () => {
    respond = () => answer(board([
      flight({ no: 'A1', expected: at('10:51'), delay: 21, status: 'delayed' }),
      flight({ no: 'A2', expected: at('10:33'), delay: 3 }),
      flight({ no: 'A3', expected: at('10:20'), delay: -10 }),
      flight({ no: 'A4' }),
      flight({ no: 'A5', status: 'cancelled', expected: at('14:00'), delay: 90 }),
      flight({ no: 'A6', expected: at('10:35'), delay: 5 }),
    ]));
    await mount();
    const times = rowsOf(departures()).map((r) => r.querySelector('td:last-child').textContent);
    expect(times.map((x) => x.startsWith('New time '))).toEqual([true, false, false, false, false, true]);
  });

  it('never strikes the scheduled time through: strike means cancelled', async () => {
    respond = () => answer(board([flight({ expected: at('10:51'), delay: 21, status: 'delayed' })]));
    await mount();
    const [row] = rowsOf(departures());
    expect(row.querySelector('td:last-child').innerHTML).not.toMatch(/line-through|<s>|<del>/);
  });

  it('puts a heading over every column, so a screen reader and the eye both find them', async () => {
    respond = () => answer(board([flight()]), board([flight()]));
    await mount();
    const names = (region) => within(region).getAllByRole('columnheader').map((h) => h.textContent);
    expect(names(departures())).toEqual(['Airline', 'To', 'Time']);
    showTab('Arrivals');
    expect(names(arrivals())).toEqual(['Airline', 'From', 'Time']);
  });

  it('lets the keyboard reach the scroll area of each list', async () => {
    await mount();
    expect(departures().tabIndex).toBe(0);
    showTab('Arrivals');
    expect(arrivals().tabIndex).toBe(0);
  });

  it('shows one list at a time, and a switch starts the other at the top', async () => {
    await mount();
    expect(screen.queryByRole('group', { name: 'Arrivals' })).toBeNull();
    showTab('Arrivals');
    expect(screen.queryByRole('group', { name: 'Departures' })).toBeNull();
  });

  it('shows Madrid time whatever the device zone, and the expected time when it differs', async () => {
    respond = () => answer(board([flight({ scheduled: Date.parse('2026-12-23T22:30:00Z'), expected: Date.parse('2026-12-23T22:50:00Z'), delay: 20, status: 'delayed' })]));
    await mount();
    const [row] = rowsOf(departures());
    expect(row.textContent).toContain('23:30');
    expect(row.textContent).toContain('New time 23:50');
    expect(row.textContent).toContain('+20 min');
  });

  it('shows the delay from 5 minutes, and both the status and the delay for a closed gate', async () => {
    respond = () => answer(board([
      flight({ no: 'FR994', status: 'closed', delay: 115, expected: at('12:25') }),
      flight({ no: 'VY2', status: 'ontime', delay: 4 }),
    ]));
    await mount();
    const [closed, small] = rowsOf(departures());
    expect(within(closed).getByText('Gate closed')).toBeTruthy();
    expect(closed.textContent).toContain('+1h 55m');
    expect(small.textContent).not.toMatch(/late/);
  });

  it('reads a cancelled flight as cancelled, with no delay and no second time, and the name struck through', async () => {
    respond = () => answer(board([flight({ no: 'LL2627', status: 'cancelled', delay: 1155, expected: at('14:00') })]));
    await mount();
    const [row] = rowsOf(departures());
    expect(within(row).getAllByRole('cell')[2].textContent).toBe('10:30'); // only the scheduled time, no second line
    expect(within(row).getAllByRole('cell')[1].textContent).toContain('Cancelled');
    expect(row.textContent).not.toMatch(/late|14:00|\+/);
    expect(within(row).getByText('LL2627').style.textDecoration).not.toBe('line-through'); // the badge is not struck through
    expect(within(row).getByText('Barcelona').style.textDecoration).toBe('line-through');
    expect(row.querySelector('td:last-child > div').style.textDecoration).toBe('line-through'); // the time too
  });

  it("puts tomorrow's flights under a line in the same table", async () => {
    respond = () => answer(board([flight(), flight({ no: 'VY9', scheduled: at('06:10', '2026-12-24') })]));
    await mount();
    expect(within(departures()).getByRole('columnheader', { name: 'Tomorrow, 24 December' })).toBeTruthy();
    expect(within(departures()).getAllByRole('table')).toHaveLength(1);
  });

  it('ends with tomorrow: the third day Aena sends is not shown, and midnight moves the line', async () => {
    const start = Date.parse('2026-12-23T22:50:00Z'); // 23:50 in Madrid
    vi.setSystemTime(start);
    respond = () => answer(board([flight({ no: 'VY24', scheduled: at('06:10', '2026-12-24') }), flight({ no: 'VY25', scheduled: at('06:10', '2026-12-25') })]));
    await mount();
    expect(onList('VY24')).not.toBeNull();
    expect(onList('VY25')).toBeNull();
    expect(within(departures()).getByRole('columnheader', { name: 'Tomorrow, 24 December' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
    expect(onList('VY25')).not.toBeNull();
    expect(within(departures()).getByRole('columnheader', { name: 'Tomorrow, 25 December' })).toBeTruthy();
  });

  it('keeps a flight just past midnight, still on today\'s board, above the tomorrow line', async () => {
    vi.setSystemTime(Date.parse('2026-12-23T23:10:00Z')); // 00:10 on the 24th in Madrid
    respond = () => answer(board([flight({ no: 'VY0', scheduled: at('00:30', '2026-12-24') })]));
    await mount();
    expect(onList('VY0')).not.toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Tomorrow/ })).toBeNull();
  });

  it('gives every status its Status Colour role, and normal text to the ones as planned', async () => {
    const roles = { boarding: 'go', ready: 'go', landed: 'go', bags: 'go', lastcall: 'hurry', delayed: 'change', newgate: 'change', diverted: 'change', cancelled: 'off', closed: 'past', departed: 'past', finished: 'past' };
    const names = { boarding: 'Boarding', ready: 'Ready', landed: 'Landed', bags: 'Baggage', lastcall: 'Last call', delayed: 'Delayed', newgate: 'New gate', diverted: 'Diverted', cancelled: 'Cancelled', closed: 'Gate closed', departed: 'Departed', finished: 'Finished' };
    const plain = { scheduled: 'Scheduled', ontime: 'On time', air: 'In the air', approaching: 'Approaching' };
    respond = () => answer(board([...Object.keys({ ...roles, ...plain }).map((status, i) => flight({ no: `A${i}`, status, expected: at('10:30') }))]));
    await mount();
    const rows = rowsOf(departures());
    Object.keys(roles).forEach((status, i) => {
      const label = within(rows[i]).getByText(names[status]);
      expect(label.style.color, status).toBe(`var(--status-${roles[status]}-text)`);
      expect(label.style.background, status).toContain(`var(--status-${roles[status]}-fill)`);
    });
    Object.entries(plain).forEach(([, word], i) => {
      const label = within(rows[Object.keys(roles).length + i]).getByText(word);
      expect(label.style.background).toBe('');
      expect(label.style.color).toBe('');
    });
  });

  it('shows the gate and the belt black on yellow, and the number as a soft blue label', async () => {
    respond = () => answer(board([flight({ gate: 'B12' })]), board([flight({ belt: '3', status: 'landed' })]));
    await mount();
    const gate = within(rowsOf(departures())[0]).getByText('Gate B12');
    expect([gate.style.color, gate.style.background]).toEqual(['var(--status-place-text)', 'var(--status-place-fill)']);
    expect(within(rowsOf(departures())[0]).getByText('VY1000').style.color).toBe('var(--status-number-text)');
    showTab('Arrivals');
    expect(within(rowsOf(arrivals())[0]).getByText('Belt 3').style.background).toBe('var(--status-place-fill)');
  });

  it('colours a late time and its delay orange, and a small change not at all', async () => {
    respond = () => answer(board([flight({ no: 'A1', status: 'delayed', delay: 30, expected: at('11:00') }), flight({ no: 'A2', delay: 3, expected: at('10:33') })]));
    await mount();
    const [late, small] = rowsOf(departures());
    expect(within(late).getByText('11:00').style.color).toBe('var(--status-change-text)');
    expect(within(late).getByText('+30 min').style.color).toBe('var(--status-change-text)');
    expect(within(small).getByText('10:33').style.color).toBe('var(--text-primary)');
  });

  it('reads the time cell in order: new time, scheduled time with its hidden word, delay', async () => {
    respond = () => answer(board([flight({ status: 'delayed', delay: 130, expected: at('12:40') })]));
    await mount();
    expect(within(rowsOf(departures())[0]).getAllByRole('cell')[2].textContent).toBe('New time 12:40Scheduled 10:30 +2h 10m');
  });

  it('makes the whole row quiet when it is closed, departed or finished, with no text faded by opacity', async () => {
    respond = () => answer(board([flight({ no: 'A1', gate: 'B12', status: 'closed', delay: 20, expected: at('10:50') }), flight({ no: 'A2', gate: 'B3', status: 'boarding' })]));
    await mount();
    const [past, live] = rowsOf(departures());
    const quiet = 'var(--text-secondary)';
    expect(within(past).getByText('Barcelona').style.color).toBe(quiet);
    expect(within(past).getByText('10:50').style.color).toBe(quiet);
    expect(within(past).getByText('+20 min').style.color).toBe(quiet);
    expect(within(past).getByText('Gate B12').style.background).toBe('var(--status-past-fill)'); // no yellow
    expect(within(past).getByText('A1').style.background).toBe('var(--status-past-fill)');
    expect(within(past).getByText('Gate closed').style.color).toBe('var(--status-past-text)');
    expect(past.querySelector('img').parentElement.style.opacity).toBe('0.6'); // the logo only
    expect([...past.querySelectorAll('*')].filter((el) => el !== past.querySelector('img').parentElement).every((el) => !el.style.opacity)).toBe(true);
    expect(within(live).getByText('Gate B3').style.background).toBe('var(--status-place-fill)');
    expect(live.querySelector('img').parentElement.style.opacity).toBe('');
  });

  it('leaves a cancelled flight loud: struck city, off label, scheduled time in normal text, no gate, not quiet', async () => {
    respond = () => answer(board([flight({ status: 'cancelled', gate: 'B12', delay: 90, expected: at('14:00') })]));
    await mount();
    const [row] = rowsOf(departures());
    expect(within(row).getByText('Cancelled').style.color).toBe('var(--status-off-text)');
    expect(within(row).getByText('10:30').style.color).toBe('var(--text-primary)');
    expect(within(row).getByText('Barcelona').style.color).toBe('var(--text-primary)');
    expect(row.textContent).not.toContain('Gate');
    expect(row.querySelector('img').parentElement.style.opacity).toBe('');
  });

  it('shows only the logo in the first column and keeps its place when it does not load', async () => {
    await mount();
    const [row] = rowsOf(departures());
    const logo = row.querySelector('img');
    expect(logo.getAttribute('src')).toBe('/airlines/VY.png');
    expect(logo.getAttribute('alt')).toBe('');
    expect(logo.getAttribute('loading')).toBe('lazy');
    expect(logo.getAttribute('width')).toBe('32');
    expect(within(row).getAllByRole('cell')[0].textContent).toBe('Airline');
    fireEvent.error(logo);
    expect(logo.style.visibility).toBe('hidden'); // hidden, not removed, so the cities stay aligned
    expect(logo.style.display).not.toBe('none');
    expect(within(row).getByText('VY1000')).toBeTruthy(); // the number badge is still there
  });

  it('lets the other numbers of a codeshare take turns beside the time, and stand still with reduced motion', async () => {
    respond = () => answer(board([flight({ no: 'IB3000', also: ['VY5000', 'AA100'] }), flight({ no: 'LX1', also: ['LH2'] })]));
    await mount();
    expect(screen.getByText('VY5000 +1')).toBeTruthy();
    expect(screen.getByText('LH2')).toBeTruthy(); // one other number: no +0
    expect(within(rowsOf(departures())[0]).getByText('IB3000')).toBeTruthy(); // the first column keeps the operator's number
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText('AA100 +1')).toBeTruthy();
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await mount();
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(screen.getByText('VY5000 +1')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('lets a flight leave between polls, without a new answer', async () => {
    respond = () => answer(board([flight({ no: 'GONE1', status: 'departed', expected: NOW + 5 * 60_000 })]));
    await mount();
    expect(onList('GONE1')).not.toBeNull();
    respond = () => { throw new Error('offline'); };
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    expect(onList('GONE1')).toBeNull();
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
    showTab('Arrivals');
    expect(within(arrivals()).getByText('No flights to show.')).toBeTruthy();
  });

  it('warns on a stale board with the time of its data', async () => {
    respond = () => answer(board([flight()], { stale: true, checkedAt: '2026-12-23T08:52:00Z' }));
    await mount();
    expect(screen.getByRole('status').textContent).toContain('Data from 09:52. Aena has not answered since');
  });

  it('keeps the last answer without a connection, with its time, and drops it after 10 minutes', async () => {
    await mount();
    respond = () => { throw new Error('offline'); };
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('No connection. Showing the board from 09:59.')).toBeTruthy();
    expect(onList('VY1000')).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(onList('VY1000')).toBeNull();
    expect(screen.getByText('No connection and no recent flights to show.')).toBeTruthy();
  });

  it('shows a short message when the server has switched the board off', async () => {
    respond = () => ({ off: true });
    await mount();
    expect(screen.getByText('The flight board is not available right now.')).toBeTruthy();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('credits Aena and says the times are not official, and no one else', async () => {
    await mount();
    expect(screen.getByText('Flights: Aena. Times are not official.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/adsb/i);
  });

  it.each([['en', 'London Stansted'], ['es', 'Londres Stansted'], ['ca', 'Londres Stansted']])('names the city in %s', async (lang, name) => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    respond = () => answer(board([flight({ iata: 'STN', city: 'Londres / Stansted' }), flight({ no: 'XX1', iata: 'ZZZ', city: 'Ciudad Nueva' })]), board([]));
    await mount();
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('Ciudad Nueva')).toBeTruthy(); // not in our table: Aena's name
  });
  it('is told in Spanish and Valencian too', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ca');
    respond = () => answer(board([flight({ status: 'closed', delay: 55, expected: at('11:25') })]));
    await mount();
    expect(screen.getByText('Porta tancada')).toBeTruthy();
    expect(document.body.textContent).toContain('+55 min');
    expect(screen.getByRole('button', { name: 'Tanca el panell de vols' })).toBeTruthy();
  });
});

describe('the sheet', () => {
  it('is named, is not a modal dialog, and closes with its button and with Escape after its animation', async () => {
    await mount();
    const sheet = screen.getByRole('complementary', { name: 'Valencia Airport flight board' });
    expect(sheet.hasAttribute('aria-modal')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(sheet).getByRole('heading', { name: 'Valencia Airport' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close the flight board' }));
    expect(onClose).not.toHaveBeenCalled();
    await dismissed();
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('can be expanded and collapsed with its button, and opens expanded', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse station panel' }));
    expect(screen.getByRole('button', { name: 'Expand station panel' })).toBeTruthy();
  });

  it('leaves Escape to a dialog drawn above it', async () => {
    await mount();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(onClose).not.toHaveBeenCalled();
    dialog.remove();
  });

  it('does not take the focus', async () => {
    const other = document.createElement('button');
    document.body.appendChild(other);
    other.focus();
    await mount();
    expect(document.activeElement).toBe(other);
    screen.getByText('opener').focus();
    expect(document.activeElement).toBe(screen.getByText('opener'));
    other.remove();
  });

  it('leaves nothing running after it closes: every interval it started is cleared, and the key listener is gone', async () => {
    respond = () => answer(board([flight({ also: ['VY5000'] })]));
    const started = [];
    const cleared = [];
    const set = globalThis.setInterval;
    const clear = globalThis.clearInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation((...args) => { const id = set(...args); started.push(id); return id; });
    vi.spyOn(globalThis, 'clearInterval').mockImplementation((id) => { cleared.push(id); clear(id); });
    await mount();
    expect(started.length).toBeGreaterThanOrEqual(2); // the poll and the codeshare turn
    cleanup();
    expect(started.filter((id) => !cleared.includes(id))).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('has a Departures/Arrivals pill that opens on Departures', async () => {
    await mount();
    expect(screen.getByRole('tab', { name: 'Departures' }).getAttribute('aria-selected')).toBe('true');
    showTab('Arrivals');
    expect(screen.getByRole('tab', { name: 'Arrivals' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tablist', { name: 'Board to show' })).toBeTruthy();
  });
});

describe('opening a flight', () => {
  const rich = (over) => flight({ no: 'VY7869', also: ['IB5867'], airline: 'Vueling', expected: at('10:50'), delay: 20, status: 'delayed', terminal: '1', gate: '11 / 12', desks: '29-34', ...over });
  const opener = (region, name) => within(region).getByRole('button', { name: new RegExp(`flight ${name}`) });

  it('shows the facts we have, in the row, with a button that says what it opens and whether it is open', async () => {
    respond = () => answer(board([rich()]));
    await mount();
    const btn = opener(departures(), 'VY7869');
    expect(btn.getAttribute('aria-label')).toBe('Details of flight VY7869 to Barcelona, 10:30');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const detail = document.getElementById(btn.getAttribute('aria-controls'));
    const facts = Object.fromEntries([...detail.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextSibling.textContent]));
    expect(facts).toEqual({ 'Flight numbers': 'VY7869, IB5867', Airline: 'Vueling', Scheduled: '10:30', Expected: '10:50', Status: 'Delayed, 20 min late', Terminal: '1', Aircraft: 'A320', 'Check-in desks': '29-34', Gate: '11 / 12' });
    expect(detail.closest('table')).toBe(within(departures()).getByRole('table')); // inside the table, as a row
    expect(detail.tagName).toBe('TR');
  });

  it('leaves out what Aena did not send, shows hall and belt for an arrival, and no expected time for a cancelled flight', async () => {
    respond = () => answer(board([]), board([flight({ no: 'FR1', status: 'cancelled', type: null, hall: '2', belt: '3', expected: null, delay: null })]));
    await mount();
    showTab('Arrivals');
    fireEvent.click(opener(arrivals(), 'FR1'));
    const detail = arrivals().querySelector('.fb-detail');
    expect([...detail.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Flight numbers', 'Scheduled', 'Status', 'Hall', 'Belt']);
  });

  it('opens one flight at a time, and a second tap closes it', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2' })]));
    await mount();
    fireEvent.click(opener(departures(), 'A1'));
    fireEvent.click(opener(departures(), 'A2'));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(1);
    expect(opener(departures(), 'A1').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(opener(departures(), 'A2'));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
  });

  it('opens from a tap anywhere on the row, once, and from the keyboard on its button', async () => {
    await mount();
    const [row] = rowsOf(departures());
    fireEvent.click(within(row).getAllByRole('cell')[2]);
    expect(opener(departures(), 'VY1000').getAttribute('aria-expanded')).toBe('true');
    expect(row.dataset.open).toBe('true');
    fireEvent.click(opener(departures(), 'VY1000')); // the button's click bubbles to the row: one toggle, not two
    expect(opener(departures(), 'VY1000').getAttribute('aria-expanded')).toBe('false');
    expect(row.dataset.open).toBeUndefined();
  });

  it('stays open through an update, and closes without a jump when the flight leaves the board', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2', status: 'departed', expected: NOW + 4 * 60_000 })]));
    await mount();
    fireEvent.click(opener(departures(), 'A1'));
    respond = () => answer(board([flight({ no: 'A1', status: 'boarding' }), flight({ no: 'A2', status: 'departed', expected: NOW + 4 * 60_000 })]));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(opener(departures(), 'A1').getAttribute('aria-expanded')).toBe('true');
    expect(within(document.querySelector('.fb-detail')).getByText('Boarding')).toBeTruthy();
    respond = () => answer(board([flight({ no: 'A2', status: 'departed', expected: NOW + 4 * 60_000 })]));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    expect(onList('A1')).toBeNull();
  });
});

describe('which flight is open', () => {
  const opener = (region, name) => within(region).getByRole('button', { name: new RegExp(`flight ${name}`) });
  const polled = async (flights) => { respond = () => answer(board(flights)); await act(() => vi.advanceTimersByTimeAsync(30_000)); };

  it('is the same flight when Aena sends its codeshare group in another order: it stays open and keeps the focus', async () => {
    const group = (no, also) => flight({ no, also, airline: 'Vueling' });
    respond = () => answer(board([group('VY7869', ['IB5867']), flight({ no: 'A2' })]));
    await mount();
    fireEvent.click(opener(departures(), 'VY7869'));
    const btn = opener(departures(), 'VY7869');
    btn.focus();
    await polled([group('IB5867', ['VY7869']), flight({ no: 'A2' })]);
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(1);
    const after = opener(departures(), 'IB5867');
    expect(after).toBe(btn); // the same element: React did not replace the row
    expect(after.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(btn);
    expect(document.querySelector('.station-arrival-row').dataset.key).toBe(`IB5867-${at('10:30')}`);
  });

  it('stays closed when a flight that left comes back', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2' })]));
    await mount();
    fireEvent.click(opener(departures(), 'A1'));
    await polled([flight({ no: 'A2' })]);
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    await polled([flight({ no: 'A1' }), flight({ no: 'A2' })]);
    expect(opener(departures(), 'A1').getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
  });

  it('closes when the list changes, so Escape does not act on a flight nobody sees', async () => {
    respond = () => answer(board([flight({ no: 'A1' })]), board([flight({ no: 'B1' })]));
    await mount();
    fireEvent.click(opener(departures(), 'A1'));
    showTab('Arrivals');
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets Escape close the open flight and not the board when there is no search text', async () => {
    await mount();
    fireEvent.click(opener(departures(), 'VY1000'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener(departures(), 'VY1000'));
  });
});

describe('a codeshare turn', () => {
  it('draws only the rows that have codeshares again', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2', also: ['B2', 'C2'] }), flight({ no: 'A3' })]));
    await mount();
    vi.mocked(airportName).mockClear();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText('C2 +1')).toBeTruthy(); // the turn happened
    expect(airportName).toHaveBeenCalledTimes(1);
  });
});

describe('keeping the place in the list', () => {
  // jsdom has no layout: every row is 50 px tall in a list that starts at 100 and is 300 high, and scrollTop is a plain number.
  let proto;
  beforeEach(() => {
    proto = { rect: Element.prototype.getBoundingClientRect, height: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight') };
    Element.prototype.getBoundingClientRect = function rect() {
      if (this.classList?.contains('fb-scroll')) return { top: 100, bottom: 400 };
      const list = this.closest('.fb-scroll');
      const top = 100 + [...list.querySelectorAll('[data-key]')].indexOf(this) * 50 - list.scrollTop;
      return { top, bottom: top + 50 };
    };
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return this.classList.contains('fb-scroll') ? 300 : 0; } });
  });
  afterEach(() => { Element.prototype.getBoundingClientRect = proto.rect; Object.defineProperty(Element.prototype, 'clientHeight', proto.height); });

  const many = (from, to) => Array.from({ length: to - from }, (_, i) => flight({ no: `F${String(from + i).padStart(2, '0')}` }));
  const scrollTo = (list, y) => { list.scrollTop = y; fireEvent.scroll(list); };
  const poll = async (flights) => { respond = () => answer(flights === null ? { checkedAt: null, flights: null } : board(flights)); await act(() => vi.advanceTimersByTimeAsync(30_000)); };
  const listOf = () => departures();
  const start = async () => {
    respond = () => answer(board(many(0, 30)));
    await mount();
    const list = listOf();
    Object.defineProperty(list, 'scrollTop', { value: 0, writable: true });
    scrollTo(list, 500); // F10 is the first flight in view
    return list;
  };

  it('keeps the first flight in view where it was when flights leave at the top', async () => {
    const list = await start();
    await poll(many(3, 30));
    expect(list.scrollTop).toBe(350);
  });

  it('does not measure the rows on a codeshare turn', async () => {
    const list = await start();
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(rect).not.toHaveBeenCalled();
    expect(list.scrollTop).toBe(500);
  });

  it('keeps the earlier place when the list has no data for a moment and comes back', async () => {
    const list = await start();
    await poll(null);
    expect(within(departures()).getByText('No data for departures right now.')).toBeTruthy();
    scrollTo(list, 0); // the browser clamps the scroll when the rows are gone
    await poll(many(0, 30));
    expect(list.scrollTop).toBe(500);
  });
});

describe('the search', () => {
  const type = (text) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search flights' }), { target: { value: text } });
  const numbers = (region) => within(region).queryAllByRole('button', { name: /Details of flight/ }).map((b) => b.getAttribute('aria-label').match(/flight (\S+)/)[1]);
  beforeEach(() => {
    respond = () => answer(
      board([flight({ no: 'VY7869', also: ['IB5867'], airline: 'Vueling' }), flight({ no: 'LX2140', iata: 'ZRH', city: 'Zurich', airline: 'Swiss International Airlines', scheduled: at('11:00') })]),
      board([flight({ no: 'IB123', iata: 'IBZ', city: 'Ibiza', airline: 'Iberia' })]),
    );
  });

  it.each(['IB5867', 'ib 5867', '5867', 'vueling'])('keeps the flight that matches %s and nothing else', async (q) => {
    await mount();
    type(q);
    expect(numbers(departures())).toEqual(['VY7869']);
  });

  it('finds a city in any of the three languages, whatever the accents and case', async () => {
    respond = () => answer(board([flight({ no: 'LX2140', iata: 'ZRH', city: 'Zurich' }), flight({ no: 'VY9', iata: 'AGP', city: 'Málaga' })]), board([]));
    await mount();
    for (const q of ['zurich', 'ZÚRICH', 'zúric', 'zuric', 'Zuric']) { type(q); expect(numbers(departures()), q).toEqual(['LX2140']); }
    for (const q of ['malaga', 'MALAGA', 'málaga']) { type(q); expect(numbers(departures()), q).toEqual(['VY9']); }
  });

  it('treats a query of only spaces or punctuation as no search', async () => {
    await mount();
    type(' - . ');
    expect(numbers(departures())).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Matches in/ })).toBeNull();
    expect(screen.queryByText(/No flights match/)).toBeNull();
  });

  it('offers the other list only while there is a query', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: /Matches in/ })).toBeNull();
    type('ibiza');
    expect(screen.getByRole('button', { name: /Matches in/ })).toBeTruthy();
    type('');
    expect(screen.queryByRole('button', { name: /Matches in/ })).toBeNull();
  });

  it('says so when nothing matches, and one tap on the clear button brings the list back', async () => {
    await mount();
    type('zzz');
    expect(within(departures()).getByRole('status').textContent).toBe('No flights match "zzz".');
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(screen.getByRole('searchbox').value).toBe('');
    expect(numbers(departures())).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('looks in both lists and offers the other one when the match is there', async () => {
    await mount();
    type('ibiza');
    expect(within(departures()).getByText('No flights match "ibiza".')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Matches in Arrivals: 1' }));
    expect(screen.getByRole('tab', { name: 'Arrivals' }).getAttribute('aria-selected')).toBe('true');
    expect(numbers(arrivals())).toEqual(['IB123']);
    expect(document.activeElement).toBe(arrivals()); // the button is gone with its list, so the focus goes to the other list
  });

  it('closes a flight that the search takes away', async () => {
    await mount();
    fireEvent.click(within(departures()).getByRole('button', { name: /flight LX2140/ }));
    type('vueling');
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
  });

  it('lets Escape close the open flight first, then the search text, then the board', async () => {
    await mount();
    type('zurich');
    fireEvent.click(within(departures()).getByRole('button', { name: /flight LX2140/ }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    expect(screen.getByRole('searchbox').value).toBe('zurich');
    expect(document.activeElement).toBe(within(departures()).getByRole('button', { name: /flight LX2140/ })); // focus stays on the row
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('searchbox').value).toBe('');
    await dismissed();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await dismissed();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets Android Back peel the same layers as Escape: the open flight, then the search text, then the board', async () => {
    await mount();
    let result;
    const back = () => { act(() => { result = window.dispatchEvent(new Event(FLIGHT_BACK, { cancelable: true })); }); return result; }; // false: the board used the press
    type('zurich');
    fireEvent.click(within(departures()).getByRole('button', { name: /flight LX2140/ }));
    expect(back()).toBe(false);
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    expect(screen.getByRole('searchbox').value).toBe('zurich');
    expect(back()).toBe(false);
    expect(screen.getByRole('searchbox').value).toBe('');
    expect(back()).toBe(true); // nothing left: the app closes the board
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is told in Spanish and Valencian', async () => {
    for (const [lang, label, none] of [['es', 'Buscar vuelos', 'Ningún vuelo coincide con «zzz».'], ['ca', 'Cerca vols', 'Cap vol coincideix amb «zzz».']]) {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      await mount();
      fireEvent.change(screen.getByRole('searchbox', { name: label }), { target: { value: 'zzz' } });
      expect(screen.getAllByText(none).length).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe('the parts it shares with the station boards', () => {
  const t = (k) => k;
  it('keeps the Now and Timetable tabs of ViewPill unless it is given others', () => {
    const { unmount } = render(<ViewPill view="now" onChange={() => {}} t={t} />);
    expect(screen.getByRole('tablist').getAttribute('aria-label')).toBe('stationPanel.viewAria');
    expect(screen.getAllByRole('tab').map((b) => b.textContent)).toEqual(['stationPanel.tabNow', 'stationPanel.tabTimetable']);
    unmount();
  });
  it('keeps the Line, Towards and Due headings of ArrivalsHead unless it is given labels', () => {
    render(<table><ArrivalsHead t={t} /></table>);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['stationPanel.line', 'stationPanel.towards', 'stationPanel.due']);
  });
});
