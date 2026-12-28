// @vitest-environment jsdom
// Timetable tab of the Renfe boards (#466, ADR-0032): the bundled data through the real board.
import React from 'react';
import { render, screen, cleanup, act, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import { resetAdifBoardService, setAdifSocketFactory } from '../services/adifBoardService';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';
import recorded from '../services/fixtures/adif/arrivals_2026-12-26.json';
import RenfeStationBoard from './RenfeStationBoard';

const live = vi.hoisted(() => ({ cancelled: new Set() }));
vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(async () => []), fetchRenfeSalidas: vi.fn(async () => []), cancelledTrainNumbers: () => live.cancelled, RENFE_CACHE_TTL_MS: 30000,
}));

const silla = { id: 'renfe:64200', name: 'Silla', lines: ['C1', 'C2'] };
const nord = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2', 'C3', 'C6'], allTrains: true };
const sorolla = { id: 'renfe:03216', name: 'Joaquin Sorolla', lines: [], allTrains: true };

const sockets = [];
class FakeSocket {
  constructor() { sockets.push(this); }
  send() {}
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
}
const advance = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const tab = (name) => fireEvent.click(screen.getByRole('tab', { name }));
const open = async (station, from) => {
  render(<RenfeStationBoard station={station} onClose={() => {}} />);
  await advance();
  if (from) { tab(from); await advance(); }
  tab('Timetable');
  await advance();
};
const rows = () => [...document.querySelectorAll('[data-tt-row]')];
const times = () => rows().map((r) => r.textContent.match(/\d\d:\d\d/)[0]);
const numberOf = (r) => r.textContent.match(/\d{5}/)[0];
const rowOf = (number) => rows().find((r) => numberOf(r) === number);
const chip = (name) => screen.getByRole('button', { name });
const press = async (el) => { fireEvent.click(el); await advance(); };
const pickDay = async (n) => {
  await press(screen.getByRole('button', { name: 'Choose day and time' }));
  const dialog = screen.getByRole('dialog');
  await press(dialog.querySelectorAll('button[aria-pressed]')[n]);
  await press([...dialog.querySelectorAll('button')].at(-1));
};
const day = () => screen.getByRole('button', { name: 'Choose day and time' }).textContent;
const filters = () => within(screen.getByRole('group', { name: 'Filter by line' })).getAllByRole('button').map((b) => b.textContent);

beforeAll(() => Promise.all([loadRenfeTimetable(nord.lines), loadRenfeTimetable(silla.lines), loadRenfeTimetable([]), loadRenfeLongDistance()]));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T13:19:00+01:00'));
  live.cancelled = new Set();
  sockets.length = 0;
  resetAdifBoardService();
  setAdifSocketFactory(() => new FakeSocket());
  localStorage.setItem('xarxa_all_trains', '1');
  resetAllTrainsSwitch();
});
afterEach(() => {
  cleanup();
  resetAdifBoardService();
  localStorage.clear();
  resetAllTrainsSwitch();
  vi.useRealTimers();
});

describe('Departures / Arrivals switch', () => {
  it.each([[undefined, 'Departures', 'Towards'], ['Arrivals', 'Arrivals', 'From']])('starts on the list the user came from (%s)', async (from, on, head) => {
    await open(silla, from);
    expect(chip(on).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('columnheader', { name: head })).toBeTruthy();
    expect(screen.getByRole('table', { name: `${on} at Silla` })).toBeTruthy();
  });

  it('keeps the day, the hour and the filter when it changes', async () => {
    await open(silla);
    await pickDay(2);
    await press(screen.getByRole('button', { name: 'Forward 1 hour' }));
    await press(within(screen.getByRole('group', { name: 'Filter by line' })).getByText('C2').closest('button'));
    const before = day();
    await press(chip('Arrivals'));
    expect(day()).toBe(before);
    expect(within(screen.getByRole('group', { name: 'Filter by line' })).getByText('C2').closest('button').getAttribute('aria-pressed')).toBe('true');
    expect(rows().every((r) => r.querySelector('.station-line-badge').textContent === 'C2')).toBe(true);
  });
});

describe('rows', () => {
  it('are badge, name, number and the scheduled time; an arrival is named after its origin', async () => {
    await open(silla);
    const first = rows()[0];
    expect(first.querySelector('.board-row .station-line-badge')).toBeTruthy();
    expect(numberOf(first)).toBeTruthy();
    expect(times()).toEqual([...times()].sort());
    await press(chip('Arrivals'));
    // A train from València goes on through Silla: it arrives from València.
    expect(rows().some((r) => r.textContent.includes('València-Estació del Nord'))).toBe(true);
    expect(screen.queryByTestId('tt-note')).toBeNull();
  });

  it('mixes Cercanías and long-distance trains at Nord, each train once', async () => {
    await open(nord);
    const numbers = rows().map(numberOf);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(rows().some((r) => /Euromed/.test(r.textContent))).toBe(true);
    expect(rows().some((r) => r.querySelector('.station-line-badge').textContent === 'C6')).toBe(true);
    expect(times()).toEqual([...times()].sort());
    expect(filters()).toEqual(['C1', 'C2', 'C3', 'C6', expect.stringContaining('Euromed'), expect.stringContaining('Intercity'), expect.stringContaining('Regional')]);
    expect(screen.getByTestId('tt-note').textContent).toBe('This timetable has Renfe\'s trains only, without Iryo and Ouigo.');
  });

  it('gives Sorolla a timetable, with Adif\'s short names and the full one for a screen reader', async () => {
    await open(sorolla);
    expect(filters()).toEqual(['AVE', 'Avlo']);
    expect(rows().length).toBeGreaterThan(5);
    const chamartin = rows().find((r) => r.textContent.includes('Cl.C.'));
    expect(within(chamartin).getByText('Madrid Chamartín Clara Campoamor').className).toBe('visually-hidden');
    expect(screen.getByTestId('tt-note')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Board to show' })).toBeTruthy();
  });

  it('has the short names on Departures too, without Adif', async () => {
    render(<RenfeStationBoard station={sorolla} onClose={() => {}} />);
    await advance(5000);
    const name = screen.getAllByText('Madrid Chamartín Clara Campoamor')[0];
    expect(name.className).toBe('visually-hidden');
    expect(name.previousSibling.textContent).toContain('Cl.C.');
  });

  it.each([[sorolla, false], [nord, true]])('after the last long-distance day says those trains are not known yet (%o)', async (station, cercanias) => {
    vi.setSystemTime(new Date('2027-01-24T13:19:00+01:00'));
    await open(station);
    expect(screen.getByTestId('tt-note').textContent).not.toContain('not known');
    await pickDay(1); // 25 January
    expect(screen.getByTestId('tt-note').textContent).toBe('Long-distance trains for this day are not known yet. This timetable has Renfe\'s trains only, without Iryo and Ouigo.');
    expect(rows().length > 0).toBe(cercanias);
    expect(screen.queryByText('No more trains this day')).toBeNull();
    expect(rows().every((r) => /^C\d$/.test(r.querySelector('.station-line-badge').textContent))).toBe(true);
  });
});

describe('Cancelled Train', () => {
  const struck = (number) => rowOf(number).textContent.includes('Cancelled');

  it('is struck through with the word today, not on another day', async () => {
    await open(silla);
    const number = numberOf(rows()[20]);
    cleanup();
    live.cancelled = new Set([number]);
    await open(silla);
    expect(struck(number)).toBe(true);
    expect(rows().filter((r) => r.textContent.includes('Cancelled'))).toHaveLength(1);
    await pickDay(1);
    expect(rows().some((r) => r.textContent.includes('Cancelled'))).toBe(false);
  });

  it('is struck through when only the Adif board of the sheet knows its technical number', async () => {
    await open(nord);
    const number = numberOf(rows().filter((r) => /^C\d$/.test(r.querySelector('.station-line-badge').textContent)).at(-1));
    cleanup();
    live.cancelled = new Set(['84041']); // the road replacement's commercial number
    sockets.length = 0;
    resetAdifBoardService();
    render(<RenfeStationBoard station={nord} onClose={() => {}} />);
    act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); });
    act(() => sockets.at(-1).receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify({ station_settings: { code: '65000' }, stations: {}, trains: [{ departure_time: '2026-12-28T23:00:00+01:00', class_stop: 'origin', technical_number_planif: number, company: 'Renfe', commercial_id: [{ product: 'C1', numbers: ['84041'] }] }] })] }));
    await advance();
    tab('Timetable');
    await advance();
    expect(struck(number)).toBe(true);
  });
});

describe('Cancelled arrival', () => {
  // The recorded C2 road replacement 84046 (technical number 24048) ends at Nord. One field changed: its arrival is on the day of the test.
  const row = recorded['65000'].trains.find((t) => t.commercial_id[0].numbers[0] === '84046');
  it('is struck in Timetable arrivals when only an arrival row of the Adif board knows its technical number', async () => {
    live.cancelled = new Set(['84046']);
    render(<RenfeStationBoard station={nord} onClose={() => {}} />);
    act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); });
    act(() => sockets.at(-1).receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify({ station_settings: { code: '65000' }, stations: {}, trains: [{ ...row, arrival_time: row.arrival_time.replace('12-26', '12-28') }] })] }));
    await advance();
    tab('Arrivals');
    tab('Timetable');
    await advance();
    expect(rowOf('24048').textContent).toContain('Cancelled');
  });
});

describe('First, Now, Last for arrivals', () => {
  it('Last trains marks the last arrival of each line and product', async () => {
    await open(nord, 'Arrivals');
    await press(chip('Last trains'));
    const key = (r) => r.querySelector('.station-line-badge').textContent;
    const lastOfEach = new Map(rows().map((r) => [key(r), r]));
    const marked = rows().filter((r) => r.querySelector('[data-last]'));
    expect(marked).toEqual(rows().filter((r) => lastOfEach.get(key(r)) === r));
  });

  it('starts on now and steps by the hour', async () => {
    await open(sorolla, 'Arrivals');
    expect(day()).toContain('13:19');
    await press(screen.getByRole('button', { name: 'Forward 1 hour' }));
    expect(day()).toContain('14:19');
    await press(chip('First trains'));
    expect(day()).toContain(times()[0]);
  });
});

describe('keyboard and screen reader (#469)', () => {
  const focusTab = async (name) => { screen.getByRole('tab', { name }).focus(); tab(name); await advance(); };

  it('keeps the focus on the chosen tab when the tabs are built again', async () => {
    await open(silla);
    for (const name of ['Departures', 'Timetable', 'Arrivals']) {
      await focusTab(name);
      expect(document.activeElement).toBe(screen.getByRole('tab', { name }));
    }
  });

  it('gives no focus to a pointer that did not have it', async () => {
    await open(silla);
    tab('Arrivals'); // a click that leaves the focus alone, as in Safari
    await advance();
    expect(document.activeElement).toBe(document.body);
  });

  it('marks a bar of three chips, which StationTimetable.css fits to the width', async () => {
    await open(silla);
    expect(document.querySelectorAll('.tt-chips > .tt-three > button')).toHaveLength(3);
  });

  it('names the tabs as the airport does', async () => {
    await open(silla);
    expect(screen.getByRole('tablist', { name: 'Board to show' })).toBeTruthy();
  });

  it('says which times are the last trains', async () => {
    await open(silla);
    await press(chip('Last trains'));
    const marked = rows().filter((r) => r.querySelector('[data-last]'));
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((r) => within(r).getByText('Last train').className === 'visually-hidden')).toBe(true);
    expect(rows().filter((r) => r.textContent.includes('Last train'))).toHaveLength(marked.length);
  });

  it('keeps the focus on +1h at the last hour, where it does nothing', async () => {
    await open(silla);
    await press(screen.getByRole('button', { name: 'Choose day and time' }));
    const count = screen.getByRole('dialog').querySelectorAll('button[aria-pressed]').length;
    await press([...screen.getByRole('dialog').querySelectorAll('button')].at(-1));
    await pickDay(count - 1);
    const fwd = screen.getByRole('button', { name: 'Forward 1 hour' });
    fwd.focus();
    for (let i = 0; i < 30 && fwd.getAttribute('aria-disabled') !== 'true'; i += 1) await press(fwd);
    expect(fwd.getAttribute('aria-disabled')).toBe('true');
    expect(fwd.disabled).toBe(false);
    const before = day();
    await press(fwd);
    expect(day()).toBe(before);
    expect(document.activeElement).toBe(fwd);
  });
});
