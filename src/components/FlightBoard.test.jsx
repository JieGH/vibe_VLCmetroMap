// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import FlightBoard from './FlightBoard';
import { setFlightBoardOff } from '../services/flightBoardOff';
import { airportName } from '../utils/airportNames';
import { FLIGHT_BACK } from '../utils/flightBoard';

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
    respond = () => answer(board([flight({ gate: 'B12', status: 'boarding' })]), board([flight({ no: 'IB2000', iata: 'MAD', city: 'Madrid-Barajas Adolfo Suárez', belt: '3', status: 'landed' })]));
    await mount();
    const row = within(departures()).getAllByRole('row')[1];
    ['10:30', 'VY1000', 'Barcelona', 'B12', 'Boarding'].forEach((text) => expect(within(row).getByText(text)).toBeTruthy());
    const arrival = within(arrivals()).getAllByRole('row')[1];
    ['IB2000', 'Madrid', '3', 'Landed'].forEach((text) => expect(within(arrival).getByText(text)).toBeTruthy());
  });

  it('shows gate and belt as the bare value, with a spoken label, and the expected time with no arrow', async () => {
    respond = () => answer(board([flight({ gate: '11 / 12', expected: at('10:51'), delay: 21, status: 'delayed' })]), board([flight({ belt: '3 / 2', status: 'landed' })]));
    await mount();
    const row = within(departures()).getAllByRole('row')[1];
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['10:30', 'Expected 10:51', 'VY1000', 'Barcelona', 'Gate 11 / 12', 'Delayed21 min late']);
    expect(within(row).getByText('11 / 12')).toBeTruthy();
    expect(row.textContent).not.toMatch(/→|…/);
    expect(within(within(arrivals()).getAllByRole('row')[1]).getAllByRole('cell')[4].textContent).toBe('Belt 3 / 2');
  });

  it('puts a heading over every column, so a screen reader and the eye both find them', async () => {
    respond = () => answer(board([flight()]), board([flight()]));
    await mount();
    const names = (region) => within(region).getAllByRole('columnheader').map((h) => h.textContent);
    expect(names(departures())).toEqual(['Time', 'Expected', 'Flight', 'To', 'Gate', 'Status']);
    expect(names(arrivals())).toEqual(['Time', 'Expected', 'Flight', 'From', 'Belt', 'Status']);
  });

  it('lets the keyboard reach the scroll area of each board', async () => {
    await mount();
    for (const region of [departures(), arrivals()]) {
      const scroller = within(region).getByRole('group');
      expect(scroller.tabIndex).toBe(0);
    }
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

  it('ends with tomorrow: the third day Aena sends is not shown, and midnight moves the line', async () => {
    const start = Date.parse('2026-12-23T22:50:00Z'); // 23:50 in Madrid
    vi.setSystemTime(start);
    respond = () => answer(board([flight({ no: 'VY24', scheduled: at('06:10', '2026-12-24') }), flight({ no: 'VY25', scheduled: at('06:10', '2026-12-25') })]));
    await mount();
    expect(screen.getByText('VY24')).toBeTruthy();
    expect(screen.queryByText('VY25')).toBeNull();
    expect(within(departures()).getByRole('heading', { name: 'Tomorrow, 24 December' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
    expect(screen.getByText('VY25')).toBeTruthy();
    expect(within(departures()).getByRole('heading', { name: 'Tomorrow, 25 December' })).toBeTruthy();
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

  it.each([['en', 'London Stansted'], ['es', 'Londres Stansted'], ['ca', 'Londres Stansted']])('names the city in %s', async (lang, name) => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    respond = () => answer(board([flight({ iata: 'STN', city: 'Londres / Stansted' }), flight({ no: 'XX1', iata: 'ZZZ', city: 'Ciudad Nueva' })]), board([]));
    await mount();
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('Ciudad Nueva')).toBeTruthy(); // not in our table: Aena's name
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

  describe('with another dialog above it', () => {
    const above = (z) => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.style.zIndex = String(z);
      dialog.innerHTML = '<button>other</button>';
      document.body.appendChild(dialog);
      return dialog;
    };
    let style;
    beforeEach(() => { style = document.createElement('style'); style.textContent = '.fb { z-index: 1000; }'; document.head.appendChild(style); });
    afterEach(() => { style.remove(); document.querySelectorAll('body > [role="dialog"]').forEach((d) => d.remove()); });

    it('leaves Escape and the focus to a dialog drawn above (z-index 3000)', async () => {
      await mount();
      const other = above(3000);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
      other.querySelector('button').focus();
      expect(document.activeElement).toBe(other.querySelector('button'));
    });

    it('still acts when the dialogs drawn under it are open (the menu, z-index 40)', async () => {
      await mount();
      above(40);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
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
    expect(onClose).not.toHaveBeenCalled();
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
    expect(detail.closest('[role="table"]')).toBe(within(departures()).getByRole('table')); // inside the table, as a row
    expect(detail.getAttribute('role')).toBe('row');
  });

  it('leaves out what Aena did not send, shows hall and belt for an arrival, and no expected time for a cancelled flight', async () => {
    respond = () => answer(board([]), board([flight({ no: 'FR1', status: 'cancelled', type: null, hall: '2', belt: '3', expected: null, delay: null })]));
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Arrivals' }));
    fireEvent.click(opener(arrivals(), 'FR1'));
    const detail = within(arrivals()).getAllByRole('row').find((r) => r.className === 'fb-detail');
    expect([...detail.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Flight numbers', 'Scheduled', 'Status', 'Hall', 'Belt']);
  });

  it('opens one flight at a time, across both lists, and a second tap closes it', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2' })]), board([flight({ no: 'B1' })]));
    await mount();
    fireEvent.click(opener(departures(), 'A1'));
    fireEvent.click(opener(departures(), 'A2'));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(1);
    expect(opener(departures(), 'A1').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(opener(arrivals(), 'B1'));
    expect(opener(departures(), 'A2').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(opener(arrivals(), 'B1'));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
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
    expect(screen.queryByText('A1')).toBeNull();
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
    expect(document.querySelector('.fb-row').dataset.key).toBe(`IB5867-${at('10:30')}`);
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
    fireEvent.click(screen.getByRole('button', { name: 'Arrivals' }));
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets Escape close the open flight and not the board when there is no search text', async () => {
    await mount();
    fireEvent.click(opener(departures(), 'VY1000'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(document.querySelectorAll('.fb-detail')).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener(departures(), 'VY1000'));
  });
});

describe('a codeshare turn', () => {
  it('draws only the rows that have codeshares again', async () => {
    respond = () => answer(board([flight({ no: 'A1' }), flight({ no: 'A2', also: ['B2'] }), flight({ no: 'A3' })]));
    await mount();
    vi.mocked(airportName).mockClear();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText('B2 +1')).toBeTruthy(); // the turn happened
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
  const listOf = () => within(departures()).getByRole('group');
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
  const numbers = (region) => within(region).queryAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[2].textContent);
  beforeEach(() => {
    respond = () => answer(
      board([flight({ no: 'VY7869', also: ['IB5867'], airline: 'Vueling' }), flight({ no: 'LX2140', iata: 'ZRH', city: 'Zurich', airline: 'Swiss International Airlines', scheduled: at('11:00') })]),
      board([flight({ no: 'IB123', iata: 'IBZ', city: 'Ibiza', airline: 'Iberia' })]),
    );
  });

  it.each(['IB5867', 'ib 5867', '5867', 'vueling'])('keeps the flight that matches %s and nothing else', async (q) => {
    await mount();
    type(q);
    expect(numbers(departures()).map((n) => n.slice(0, 6))).toEqual(['VY7869']);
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
    expect(within(departures()).queryByRole('button', { name: /Matches in/ })).toBeNull();
    expect(screen.queryByText(/No flights match/)).toBeNull();
  });

  it('offers the other list only while there is a query', async () => {
    await mount();
    expect(within(departures()).queryByRole('button', { name: /Matches in/ })).toBeNull();
    type('ibiza');
    expect(within(departures()).getByRole('button', { name: /Matches in/ })).toBeTruthy();
    type('');
    expect(within(departures()).queryByRole('button', { name: /Matches in/ })).toBeNull();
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
    fireEvent.click(within(departures()).getByRole('button', { name: 'Matches in Arrivals: 1' }));
    expect(document.querySelector('.fb-boards').dataset.dir).toBe('arrivals');
    expect(numbers(arrivals())).toEqual(['IB123']);
    expect(document.activeElement).toBe(within(arrivals()).getByRole('group')); // the button is gone with its list, so the focus goes to the other list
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
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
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
