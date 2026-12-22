// @vitest-environment jsdom
// All-trains Board (#269, ADR-0024): the Adif rows in the Renfe Station board behind ?allTrains=1, with the Cercanías fallback.
import React from 'react';
import { render, screen, cleanup, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import nord from '../services/fixtures/adif/nord.json';
import { setAdifSocketFactory, resetAdifBoardService } from '../services/adifBoardService';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import RenfeStationBoard from './RenfeStationBoard';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => hook);
vi.mock('../services/stationTimetableData', () => ({ loadRenfeTimetable: vi.fn(async () => ({ calendar: { feedEnd: '20261231', dates: {} }, lines: [] })) }));

const sockets = [];
class FakeSocket {
  constructor() { this.sent = []; sockets.push(this); }
  send(s) { this.sent.push(s); }
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
  board(b) { this.receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify(b)] }); }
}

const cercanias = [{ key: 'a', line: 'C1', destination: 'Gandia', min: 600, live: false, delayMin: 0 }];
const nordStation = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'], allTrains: true };
const sorollaStation = { id: 'renfe:03216', name: 'Joaquin Sorolla', lines: [], allTrains: true };
const show = (station) => render(<RenfeStationBoard station={station} onClose={() => {}} />);
const connect = () => act(() => { sockets[0].onopen(); sockets[0].receive({}); });
const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-22T10:00:00+01:00'));
  sockets.length = 0;
  resetAdifBoardService();
  setAdifSocketFactory(() => new FakeSocket());
  localStorage.setItem('xarxa_all_trains', '1');
  resetAllTrainsSwitch();
  hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0 });
});
afterEach(() => {
  cleanup();
  resetAdifBoardService();
  localStorage.clear();
  resetAllTrainsSwitch();
  vi.useRealTimers();
});

describe('All-trains Board in the Renfe Station board (#269)', () => {
  it('shows the Adif rows with C chips, a neutral product badge, platform, delay and the footnote', () => {
    show(nordStation);
    connect();
    act(() => sockets[0].board(nord));
    expect(screen.queryByText('Gandia')).toBeNull();
    expect(screen.getByText('Alcoi')).toBeTruthy();
    expect(within(screen.getByTestId('adif-table')).getAllByText('C2')[0].className).toContain('station-line-badge');
    expect(screen.getByText('EUROMED')).toBeTruthy();
    expect(screen.getAllByText(/Platform \d/).length).toBeGreaterThan(0);
    expect(screen.getByText(/\+15 min/)).toBeTruthy();
    expect(screen.getByTestId('adif-footnote').textContent).toBe('Departures: Adif station boards (unofficial)');
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('shows the loading dots, never the Cercanías rows, while waiting; the unavailable line comes after 4 s without a board', () => {
    show(nordStation);
    connect();
    advance(3500);
    expect(screen.getByTestId('arrivals-loading')).toBeTruthy();
    expect(screen.queryByText('Gandia')).toBeNull();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
    advance(1000);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.getByTestId('adif-unavailable').textContent).toBe('Long-distance trains unavailable right now');
    expect(screen.queryByTestId('adif-footnote')).toBeNull();
  });

  it('gives a C row the live mark from the Renfe rows by technical number, and turns it not-live after 90 s without a board', () => {
    const base = nord.trains.find((x) => x.class_stop === 'intermediate' || x.class_stop === 'origin');
    const train = { ...base, class_stop: 'origin', status: 'running', announced: false, delay_out: 0, technical_number_planif: '24037', departure_time: '2026-12-22T12:00:00+01:00' };
    hook.useRenfeBoard.mockReturnValue({ rows: [{ ...cercanias[0], live: true, numbers: ['24037'] }], nowSec: 0 });
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [train] }));
    expect(within(screen.getByTestId('adif-table')).getByTestId('live')).toBeTruthy();
    advance(91_000);
    expect(within(screen.getByTestId('adif-table')).getByTestId('not-live')).toBeTruthy();
    expect(within(screen.getByTestId('adif-table')).getByText(/Scheduled/i)).toBeTruthy();
  });

  it('marks an origin row not live when Renfe does not track it', () => {
    const base = nord.trains.find((x) => x.class_stop !== 'destination');
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [{ ...base, class_stop: 'origin', status: 'running', announced: false, delay_out: 0, technical_number_planif: '99999' }] }));
    expect(within(screen.getByTestId('adif-table')).queryByTestId('live')).toBeNull();
  });

  it('shows at most BOARD_ROWS Adif departures', () => {
    const t = nord.trains.find((x) => x.class_stop !== 'destination');
    const many = { ...nord, trains: Array.from({ length: 20 }, (_, i) => ({ ...t, departure_time: `2026-12-22T11:${String(10 + i).padStart(2, '0')}:00+01:00` })) };
    show(nordStation);
    connect();
    act(() => sockets[0].board(many));
    expect(within(screen.getByTestId('adif-table')).getAllByRole('row').length).toBeLessThanOrEqual(15); // 14 rows + header
  });

  it('keeps the Cercanías rows when the Adif board has no departures left', () => {
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [] }));
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('adif-table')).toBeNull();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('switches to the Adif rows when a board arrives after the timeout', () => {
    show(nordStation);
    connect();
    advance(5000);
    act(() => sockets[0].board(nord));
    expect(screen.getByText('Alcoi')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('falls back at once when the client reports an error', () => {
    show(nordStation);
    // the hub closes on every try: the client gives up after its two reconnects
    for (let i = 0; i < 3; i += 1) { act(() => sockets.at(-1).onclose()); advance(3500); }
    expect(screen.getByTestId('adif-unavailable')).toBeTruthy();
    expect(screen.getByText('Gandia')).toBeTruthy();
  });

  it('shows only the unavailable line at Sorolla when there are no Cercanías rows and no board', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    show(sorollaStation);
    connect();
    advance(4500);
    expect(screen.getByTestId('adif-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('arrivals-loading')).toBeNull();
    expect(screen.queryByTestId('no-live-arrivals')).toBeNull();
  });

  it('is unchanged with the flag off: no socket, no footnote', () => {
    localStorage.setItem('xarxa_all_trains', '0');
    resetAllTrainsSwitch();
    show(nordStation);
    advance(9000);
    expect(sockets).toHaveLength(0);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
    expect(screen.queryByTestId('adif-footnote')).toBeNull();
  });

  it('is unchanged for a station without allTrains', () => {
    show({ id: 'renfe:64200', name: 'Silla', lines: ['C1'] });
    advance(9000);
    expect(sockets).toHaveLength(0);
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('unsubscribes when the board closes', () => {
    const { unmount } = show(nordStation);
    expect(sockets).toHaveLength(1);
    unmount();
    act(() => { /* service reset closes the shared socket */ });
    advance(9000);
    expect(sockets).toHaveLength(1);
  });
});
