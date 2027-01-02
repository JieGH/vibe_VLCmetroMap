// @vitest-environment jsdom
// The search of the train boards (#473).
import React from 'react';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import boards from '../services/fixtures/adif/arrivals_2026-12-26.json';
import { setAdifSocketFactory, resetAdifBoardService } from '../services/adifBoardService';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import { JOURNEY_BACK } from '../utils/androidBack';
import RenfeStationBoard from './RenfeStationBoard';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => hook);
vi.mock('./journey/JourneyUI', () => ({ default: ({ onBack }) => <button type="button" onClick={onBack}>leave journey</button> }));
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

const row = (over) => ({ line: 'C1', min: 600, scheduledMin: 600, delayMin: 0, live: false, ...over });
const departing = [row({ key: 'a', destination: 'Gandia', number: '24001', numbers: ['24001', '14001'] }), row({ key: 'b', line: 'C6', destination: 'Castelló de la Plana', number: '18001', numbers: ['18001'] })];
const arriving = [row({ key: 'c', destination: 'Platja i Grau de Gandia', number: '24002', numbers: ['24002'] })];
const silla = { id: 'renfe:64200', name: 'Silla', lines: ['C1', 'C2'] };
const nord = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2', 'C3', 'C5', 'C6'], allTrains: true };

const sockets = [];
class FakeSocket {
  constructor() { sockets.push(this); }
  send() {}
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
  board(b) { this.receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify(b)] }); }
}
const field = () => screen.getByRole('searchbox', { name: 'Search trains' });
const type = (value) => fireEvent.change(field(), { target: { value } });
const tab = (name) => fireEvent.click(screen.getByRole('tab', { name }));
const escape = () => fireEvent.keyDown(window, { key: 'Escape' });
const back = () => { const e = new Event(JOURNEY_BACK, { cancelable: true }); act(() => { window.dispatchEvent(e); }); return e.defaultPrevented; };
// In Chrome the listeners on window run in the order they were added, capture or not, so the board's runs before the day sheet's. jsdom runs capture first.
const chromeOrder = (name) => ['addEventListener', 'removeEventListener'].forEach((method) => {
  const real = window[method].bind(window);
  vi.spyOn(window, method).mockImplementation((type, fn, options) => real(type, fn, type === name ? false : options));
});
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const names = () => [...document.querySelectorAll('.board-table tbody')].map((b) => b.textContent);

beforeAll(() => Promise.all([loadRenfeTimetable(silla.lines), loadRenfeTimetable(nord.lines), loadRenfeLongDistance()]));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-26T13:19:30+01:00'));
  sockets.length = 0;
  resetAdifBoardService();
  setAdifSocketFactory(() => new FakeSocket());
  localStorage.setItem('xarxa_all_trains', '1');
  resetAllTrainsSwitch();
  hook.useRenfeBoard.mockImplementation((id, lines, { arrivals }) => ({ rows: arrivals ? arriving : departing, other: () => (arrivals ? departing : arriving), nowSec: 0 }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetAdifBoardService(); localStorage.clear(); resetAllTrainsSwitch(); vi.useRealTimers(); });

describe('search on a train board (#473)', () => {
  it('filters Departures by number, keeps the text over the tabs and matches the origin in Arrivals', () => {
    render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    type('14001');
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('Gandia');
    type('platja');
    expect(screen.getByRole('status').textContent).toBe('No trains match "platja".');
    fireEvent.click(screen.getByRole('button', { name: 'Matches in Arrivals: 1' }));
    expect(field().value).toBe('platja');
    expect(names()[0]).toContain('Platja i Grau de Gandia');
    type('castellon'); // the destination of a departure is no origin
    expect(screen.getByRole('status').textContent).toContain('No trains match');
  });

  it('keeps focus and text when new rows arrive, and filters them', () => {
    const { rerender } = render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    field().focus();
    type('gandia');
    const later = [...departing, row({ key: 'd', destination: 'Gandia', number: '24003' })]; // a live update: a new list
    hook.useRenfeBoard.mockReturnValue({ rows: later, nowSec: 0 });
    rerender(<RenfeStationBoard station={{ ...silla }} onClose={() => {}} />);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('gandia');
    expect(names()).toHaveLength(2);
  });

  it('clears the text with Escape and Android Back before the board closes', async () => {
    const onClose = vi.fn();
    render(<RenfeStationBoard station={silla} onClose={onClose} />);
    type('c 6');
    expect(names()).toHaveLength(1);
    escape();
    expect(field().value).toBe('');
    type('c6');
    expect(back()).toBe(true);
    expect(field().value).toBe('');
    expect(back()).toBe(false);
    await advance(400);
    expect(onClose).not.toHaveBeenCalled();
    escape();
    await advance(400);
    expect(onClose).toHaveBeenCalled();
  });

  it('searches the Adif board, and the bundled list where Adif is silent', async () => {
    render(<RenfeStationBoard station={nord} onClose={() => {}} />);
    type('euromed');
    await advance(1100);
    expect(screen.getByRole('status').textContent).toBe('No trains match "euromed".');
    act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); });
    act(() => sockets.at(-1).board(boards['65000']));
    type('alacant');
    expect(screen.getByTestId('adif-table').querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    for (const tr of names()) expect(tr).toContain('Alacant');
  });

  it('works with the line chips in Timetable and returns to the list after an empty result', async () => {
    render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    type('gandia');
    tab('Timetable');
    await advance(0);
    expect(field().value).toBe('gandia');
    expect(names().length).toBeGreaterThan(0);
    for (const tr of names()) expect(tr).toMatch(/Gandia/);
    fireEvent.click(screen.getByRole('button', { name: /C2/ }));
    expect(screen.getByRole('status').textContent).toBe('No trains match "gandia".');
    fireEvent.click(screen.getByRole('button', { name: /C2/ }));
    expect(names().length).toBeGreaterThan(0);
  });

  it('does not mark a found train as the last one of its line in Timetable', async () => {
    render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    tab('Timetable');
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: /Last trains/ }));
    expect(document.querySelector('[data-last]')).toBeTruthy();
    const early = document.querySelector('.board-table tbody').textContent.match(/\d{5}/)[0]; // the first train of the day
    type(early);
    expect(names()).toHaveLength(1);
    expect(document.querySelector('[data-last]')).toBeNull();
  });

  it('does not take a query of punctuation for a search', () => {
    render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    type(' - ');
    expect(names()).toHaveLength(2);
  });

  it('closes the day sheet with one Android Back, then clears the search, then leaves the board to close', async () => {
    chromeOrder(JOURNEY_BACK);
    render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    type('gandia');
    tab('Timetable');
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    expect(back()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field().value).toBe('gandia');
    expect(back()).toBe(true);
    expect(field().value).toBe('');
    expect(back()).toBe(false);
  });

  it('leaves the search alone while a journey is open', async () => {
    const onClose = vi.fn();
    render(<RenfeStationBoard station={{ ...silla, coordinates: [-0.42, 39.36] }} userLocation={{ status: 'located', coordinates: [-0.37, 39.46] }} onClose={onClose} />);
    type('gandia');
    const nav = () => fireEvent.click(screen.getByTestId('get-me-here'));
    nav();
    expect(back()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'leave journey' }));
    expect(field().value).toBe('gandia');
    nav();
    escape();
    await advance(400);
    expect(onClose).toHaveBeenCalled(); // as before the search: Escape closes the board
  });

  it('goes to the top of the list when the text changes, not on a live update', () => {
    const { rerender } = render(<RenfeStationBoard station={silla} onClose={() => {}} />);
    const body = document.querySelector('.station-panel-body');
    body.scrollTop = 300;
    hook.useRenfeBoard.mockReturnValue({ rows: [...departing], nowSec: 0 });
    rerender(<RenfeStationBoard station={{ ...silla }} onClose={() => {}} />);
    expect(body.scrollTop).toBe(300);
    type('gandia');
    expect(body.scrollTop).toBe(0);
  });
});
