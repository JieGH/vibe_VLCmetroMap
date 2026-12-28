// @vitest-environment jsdom
// Arrivals of the All-trains Boards, and the bundled long-distance trains when Adif is silent (#465, ADR-0032).
import React from 'react';
import { render, screen, cleanup, act, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import longDistance from '../data/renfe/avld.json';
import boards from '../services/fixtures/adif/arrivals_2026-12-26.json';
import { setAdifSocketFactory, resetAdifBoardService, adifBoardRows } from '../services/adifBoardService';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import RenfeStationBoard from './RenfeStationBoard';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';

vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(async () => []), fetchRenfeSalidas: vi.fn(async () => []), cancelledTrainNumbers: () => new Set(), RENFE_CACHE_TTL_MS: 30000,
}));

const NOW = '2026-12-26T13:19:30+01:00'; // when the boards were recorded
const nordStation = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2', 'C3', 'C5', 'C6'], allTrains: true };
const sorollaStation = { id: 'renfe:03216', name: 'Joaquin Sorolla', lines: [], allTrains: true };

const sockets = [];
class FakeSocket {
  constructor() { sockets.push(this); }
  send() {}
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
  board(b) { this.receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify(b)] }); }
}
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async (station, tab) => {
  render(<RenfeStationBoard station={station} onClose={() => {}} />);
  act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); });
  if (tab) fireEvent.click(screen.getByRole('tab', { name: tab }));
  await advance(0);
};
const answer = (code) => act(() => sockets.at(-1).board(boards[code]));
const rowOf = (testId, number) => within(screen.getByTestId(testId)).getByText(number).closest('tr');

// Real module loads do not move with fake timers, so both bundled files are loaded once before.
beforeAll(() => Promise.all([loadRenfeTimetable(nordStation.lines), loadRenfeTimetable([]), loadRenfeLongDistance()]));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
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

describe('Adif arrivals', () => {
  const at = Date.parse(NOW);
  const arr = adifBoardRows(boards['65000'], at, true);

  it('lists the trains that did not start here, under their origin, with the arrival time, delay and platform', () => {
    const here = boards['65000'].trains.filter((x) => x.class_stop !== 'origin' && Date.parse(x.arrival_time) + (x.delay_in || 0) * 60000 >= at);
    expect(arr).toHaveLength(here.length);
    expect(arr.find((r) => r.number === '01101')).toMatchObject({ destination: 'Figueres-Vilafant', scheduledMs: Date.parse('2026-12-26T13:13:00+01:00'), delayMin: 11, platform: '1', isLive: true });
    expect(arr.find((r) => r.number === '18523')).toMatchObject({ platform: 'BUS', sector: null, isLive: false }); // scheduled: not under way
  });

  it('leaves departures as they were: departure time, departure delay and departure platform', () => {
    const dep = adifBoardRows(boards['65000'], at);
    expect(dep.find((r) => r.number === '01101')).toMatchObject({ destination: 'Alacant/Alicante Terminal', scheduledMs: Date.parse('2026-12-26T13:23:00+01:00'), delayMin: 1, platform: '1' });
    expect(dep.some((r) => r.number === '18523')).toBe(false); // ends here
  });

  it('shows on the Arrivals tab "From", Iryo and Ouigo badges, no red, and the Adif footnote', async () => {
    await open(sorollaStation, 'Arrivals');
    answer('03216');
    const table = within(screen.getByTestId('adif-table'));
    expect(table.getByRole('columnheader', { name: 'From' })).toBeTruthy();
    expect(table.getAllByText('Iryo')[0].closest('.station-line-badge')).toBeTruthy();
    expect(table.getAllByText('Ouigo')[0].closest('.station-line-badge')).toBeTruthy();
    expect(within(rowOf('adif-table', '06822')).getByText('Valladolid Campo Grande')).toBeTruthy();
    expect(screen.getByTestId('adif-footnote').textContent).toBe('Departures and arrivals: Adif station boards');
  });
});

describe('without Adif', () => {
  // The bundled data moves with every refetch, so the dates here follow it.
  const dayAt = (yyyymmdd, plus, time) => {
    const day = new Date(Date.parse(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6)}T00:00Z`) + plus * 864e5);
    return new Date(`${day.toISOString().slice(0, 10)}T${time}:00+01:00`);
  };
  beforeEach(() => { vi.setSystemTime(dayAt(longDistance.first, 0, '13:19')); });

  it('shows the bundled long-distance trains at Sorolla after 1 s, the note after 4 s at the end of the list, and the Adif rows when they come', async () => {
    await open(sorollaStation);
    await advance(900);
    expect(screen.getByTestId('arrivals-loading')).toBeTruthy();
    await advance(200);
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('AVE').length).toBeGreaterThan(0);
    expect(within(table).queryByText(/Iryo|Ouigo/)).toBeNull();
    expect(within(table).queryByTestId('live')).toBeNull();
    expect(within(table).queryByTestId('not-live')).toBeNull();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
    await advance(3000);
    const note = screen.getByTestId('adif-unavailable');
    expect(note.textContent).toBe('No live data for long-distance trains right now. Iryo and Ouigo trains are not shown.');
    expect(table.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const today = dayAt(longDistance.first, 0, '12:00').toISOString().slice(0, 10); // the recorded board, as if of this day
    act(() => sockets.at(-1).board(JSON.parse(JSON.stringify(boards['03216']).replaceAll('2026-12-26', today))));
    expect(screen.getByTestId('adif-table')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it.each([undefined, 'Arrivals'])('mixes Cercanías and long-distance rows at Nord by time, within 14 rows (%s)', async (tab) => {
    await open(nordStation, tab);
    await advance(1100);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(14);
    const times = rows.map((r) => r.textContent.match(/\d\d:\d\d/)[0]);
    expect(times).toEqual([...times].sort());
    expect(rows.some((r) => /Euro|Regio/.test(r.textContent))).toBe(true);
    expect(rows.some((r) => r.querySelector('.station-line-badge')?.textContent.match(/^C\d$/))).toBe(true);
  });

  it('after the last day of the bundled data shows none of it and says so', async () => {
    vi.setSystemTime(dayAt(longDistance.lastDay, 1, '13:00'));
    await open(sorollaStation);
    await advance(4100);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByTestId('adif-unavailable').textContent).toBe('No live long-distance data, and the long-distance timetable in the app has ended. Iryo and Ouigo trains are not shown.');
  });

  // The times above and below the Tomorrow line (null without it).
  const aroundTomorrow = () => {
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    const at = rows.findIndex((r) => r.textContent === 'Tomorrow');
    const times = (list) => list.map((r) => r.textContent.match(/\d\d:\d\d/)[0]);
    return at < 0 ? null : { before: times(rows.slice(0, at)), after: times(rows.slice(at + 1)) };
  };

  it.each([[sorollaStation, undefined], [sorollaStation, 'Arrivals'], [nordStation, undefined], [nordStation, 'Arrivals']])('marks the next calendar day with the Tomorrow line (%o, %s)', async (station, tab) => {
    vi.setSystemTime(dayAt(longDistance.first, 0, '22:30'));
    await open(station, tab);
    await advance(1100);
    const { before, after } = aroundTomorrow();
    expect(before.every((time) => time >= '22:29')).toBe(true);
    expect(after[0] < '22:29').toBe(true);
    expect(after).toEqual([...after].sort());
  });

  it('after midnight the trains of the same calendar day are not under Tomorrow', async () => {
    vi.setSystemTime(dayAt(longDistance.first, 1, '00:10'));
    await open(sorollaStation);
    await advance(1100);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(aroundTomorrow()).toBeNull();
  });

  it('draws no Tomorrow line on another Cercanías board', async () => {
    vi.setSystemTime(dayAt(longDistance.first, 0, '23:00'));
    render(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: nordStation.lines }} onClose={() => {}} />);
    await advance(1100);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(aroundTomorrow()).toBeNull();
  });
});
