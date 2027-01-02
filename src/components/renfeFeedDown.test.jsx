// @vitest-environment jsdom
// #567, ADR-0039: Renfe boards and Connecting Trains cards say when their live feed is down. Fake clock, fetch and Adif socket;
// the answers have their real shapes.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import RenfeStationBoard from './RenfeStationBoard';
import RenfeConnectingTrains from './RenfeConnectingTrains';
import { clearRenfeCache } from '../services/renfeLiveService';
import { renfeOutages } from '../utils/useRenfeBoard';
import { setAdifSocketFactory, resetAdifBoardService } from '../services/adifBoardService';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import nord from '../services/fixtures/adif/nord.json';

// C1 from València Nord to Gandia at 12:10 (24200) and 12:30 (24202); arrivals at 64203 five minutes later.
vi.mock('../services/stationTimetableData', async (orig) => ({
  ...(await orig()),
  loadRenfeTimetable: async () => ({
    calendar: { feedEnd: '20991231', dates: { 20261222: ['S'] } },
    lines: [{ line: 'C1', patterns: [{ h: 'Gandia', s: '65000 64203', o: '0 5' }], starts: { S: { 0: [730, 20] } }, numbers: { S: { 0: ['24200', '24202'] } } }],
  }),
  loadRenfeLongDistance: async () => ({ first: '20261222', lastDay: '20261222', stations: {} }),
}));

const positions = { header: {}, entity: [{ vehicle: { trip: { tripId: '4000X24200C1' }, position: { latitude: 39.47, longitude: -0.38 }, stopId: '65000', vehicle: { label: 'C1-24200-PLATF.(3)' } } }] };
const updates = (extra = []) => ({ header: {}, entity: [{ tripUpdate: { trip: { tripId: '4000X24200C1' }, delay: 360 } }, ...extra] });
const cancelled = { tripUpdate: { trip: { tripId: '4000X24202C1', scheduleRelationship: 'CANCELED' } } };
const salidas = { estacion: { stopId: '65000', nombre: 'València-Estació del Nord', nucleo: '40', salidas: [] }, fechaActualizacion: '22-12-2026 12:00:00' };
const answer = (status, body) => ({ ok: status < 400, status, headers: new Headers(), text: async () => body });

let feed; // per file name: an object, a status number, a string body or an Error
let online;
const asked = (part) => fetch.mock.calls.filter(([u]) => String(u).includes(part)).length;
const gtfs = () => asked('vehicle_positions');
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const setOnline = async (v) => { online = v; await act(async () => { window.dispatchEvent(new Event(v ? 'online' : 'offline')); }); };
const fail = (what) => { feed = { vehicle_positions: what, trip_updates: what, salidas: what }; };
const line = (c) => [...c.querySelectorAll('[data-testid="feed-down"]')].map((p) => p.textContent);
const signs = (c, id) => c.querySelectorAll(`[data-testid="${id}"]`).length;

const station = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1'] };
const board = (s = station) => <RenfeStationBoard station={s} onClose={() => {}} />;
const nordCoords = [-0.377375, 39.467186];
const arrivalsTab = (c) => act(async () => { [...c.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Arrivals').click(); });

const sockets = [];
class FakeSocket {
  constructor() { sockets.push(this); }
  send() {}
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
}
const adifAnswers = () => act(async () => {
  sockets.at(-1).onopen(); sockets.at(-1).receive({});
  sockets.at(-1).receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify(nord)] });
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00+01:00') });
  feed = { vehicle_positions: positions, trip_updates: updates(), salidas };
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = String(url);
    const a = feed[u.includes('/salidas/') ? 'salidas' : u.split('/').pop().replace('.json', '')];
    if (a instanceof Error) throw a;
    if (typeof a === 'number') return answer(a, '');
    return answer(200, typeof a === 'string' ? a : JSON.stringify(a));
  }));
  clearRenfeCache(); renfeOutages.clear();
  sockets.length = 0;
  resetAdifBoardService();
  setAdifSocketFactory(() => new FakeSocket());
  localStorage.setItem('xarxa_all_trains', '1');
  resetAllTrainsSwitch();
});
afterEach(() => { cleanup(); resetAdifBoardService(); localStorage.clear(); resetAllTrainsSwitch(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Renfe Station board while its feed is down', () => {
  it('says nothing while a source answers, then shows the line and calendar signs with no delay', async () => {
    const { container } = render(board());
    await tick(100);
    expect(line(container)).toEqual([]);
    expect(signs(container, 'live')).toBe(1);
    expect(container.textContent).toContain('Delayed +6 min');
    fail(new Error('down'));
    await tick(30000);
    expect(line(container)).toEqual(['Feed is down']);
    expect(signs(container, 'timetable-sign')).toBe(2);
    expect(signs(container, 'live') + signs(container, 'not-live')).toBe(0);
    expect(container.textContent).not.toContain('Delayed');
    expect(container.textContent).toContain('12:10');
    expect(container.textContent).toContain('Platform'); // the platform of a recent answer stays
  });

  it('retries 3 times 3 s apart, then once a minute, past the cache and the last good answer, and comes back', async () => {
    const { container } = render(board());
    await tick(100);
    fail(new Error('down'));
    await tick(30000);
    const first = gtfs();
    await tick(9000);
    expect(gtfs() - first).toBe(3);
    await tick(59000);
    expect(gtfs() - first).toBe(3);
    feed = { vehicle_positions: positions, trip_updates: updates(), salidas };
    await tick(1100);
    expect(gtfs() - first).toBe(4);
    expect(line(container)).toEqual([]);
    expect(signs(container, 'live')).toBe(1);
  });

  it.each([403, 429, '<html>blocked</html>'])('does not retry quickly after the refusal %s', async (refusal) => {
    fail(refusal);
    const { container } = render(board());
    await tick(100);
    expect(line(container)).toEqual(['Feed is down']);
    await tick(59000);
    expect(gtfs()).toBe(1);
    await tick(2000);
    expect(gtfs()).toBe(2);
  });

  it('is up for Departures when only salidas answers, and down for Arrivals', async () => {
    feed.vehicle_positions = feed.trip_updates = new Error('down');
    const { container } = render(board());
    await tick(100);
    expect(line(container)).toEqual([]);
    await arrivalsTab(container);
    await tick(100);
    expect(line(container)).toEqual(['Feed is down']);
    await act(async () => { [...container.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Departures').click(); });
    expect(line(container)).toEqual([]);
  });

  it('opens Arrivals down with Departures, without the old delay, while the feed hangs (#567)', async () => {
    const { container } = render(board());
    await tick(100);
    fail(new Error('down'));
    await tick(30000);
    expect(line(container)).toEqual(['Feed is down']);
    fetch.mockImplementation(() => new Promise(() => {}));
    await arrivalsTab(container);
    await tick(100);
    expect(line(container)).toEqual(['Feed is down']);
    expect(signs(container, 'live') + signs(container, 'not-live')).toBe(0);
    expect(container.textContent).not.toContain('Delayed');
  });

  it('shows no line for an answer without trains', async () => {
    feed = { vehicle_positions: { header: {}, entity: [] }, trip_updates: { header: {}, entity: [] }, salidas };
    const { container } = render(board());
    await tick(100);
    expect(line(container)).toEqual([]);
    expect(signs(container, 'timetable-sign')).toBe(0);
    await tick(20000);
    expect(gtfs()).toBe(1);
  });

  it("says You're offline and sends nothing without a connection", async () => {
    online = false;
    const { container } = render(board());
    await tick(70000);
    expect(line(container)).toEqual(["You're offline"]);
    expect(signs(container, 'timetable-sign')).toBe(2);
    expect(gtfs() + asked('/salidas/')).toBe(0);
    await setOnline(true);
    await tick(100);
    expect(line(container)).toEqual([]);
  });

  it('keeps a Cancelled Train of a recent answer cancelled', async () => {
    feed.trip_updates = updates([cancelled]);
    const { container } = render(board());
    await tick(100);
    fail(new Error('down'));
    await tick(30000);
    expect(line(container)).toEqual(['Feed is down']);
    expect(container.textContent).toContain('Cancelled');
    expect(signs(container, 'timetable-sign')).toBe(1);
  });
});

describe('All-trains Board while a feed is down', () => {
  const allTrains = { ...station, allTrains: true };

  it('has no line while Adif rows show, though Renfe fails', async () => {
    fail(new Error('down'));
    const view = render(board(allTrains));
    await adifAnswers();
    await tick(100);
    expect(view.getByTestId('adif-table')).toBeTruthy();
    expect(line(view.container)).toEqual([]);
    expect(signs(view.container, 'timetable-sign')).toBe(0);
  });

  it('keeps the note and live Cercanías rows when only Adif fails', async () => {
    const view = render(board(allTrains));
    await tick(5000);
    expect(view.getByTestId('adif-unavailable')).toBeTruthy();
    expect(line(view.container)).toEqual([]);
    expect(signs(view.container, 'live')).toBe(1);
  });

  it('shows line and note when both fail', async () => {
    fail(new Error('down'));
    const view = render(board(allTrains));
    await tick(5000);
    expect(view.getByTestId('adif-unavailable')).toBeTruthy();
    expect(line(view.container)).toEqual(['Feed is down']);
  });

  it('offline shows the bundled rows, the note and the line at once, also after Adif rows', async () => {
    const view = render(board(allTrains));
    await adifAnswers();
    await tick(100);
    await setOnline(false);
    await tick(100);
    expect(view.queryByTestId('adif-table')).toBeNull();
    expect(view.getByTestId('adif-unavailable')).toBeTruthy();
    expect(line(view.container)).toEqual(["You're offline"]);
    expect(signs(view.container, 'timetable-sign')).toBe(2);
  });
});

describe('Connecting Trains cards', () => {
  const cards = <RenfeConnectingTrains coords={nordCoords} onSelectRenfeStation={() => {}} />;

  it('show the compact line and the 13 px calendar while down, and nothing else new while up', async () => {
    const { getAllByTestId } = render(cards);
    await tick(100);
    const card = getAllByTestId('renfe-card')[0];
    expect(line(card)).toEqual([]);
    expect(signs(card, 'timetable-sign') + signs(card, 'live') + signs(card, 'not-live')).toBe(0);
    fail(new Error('down'));
    await tick(30000);
    expect(line(card)).toEqual(['Feed is down']);
    expect(card.querySelector('[data-testid="timetable-sign"]').getAttribute('width')).toBe('13');
    expect(card.getAttribute('aria-label')).toContain('Feed is down');
  });

  it('share the request in flight with a board of the same station', async () => {
    render(<>{board()}{cards}{cards}</>);
    await tick(100);
    expect(gtfs()).toBe(1);
    expect(asked('/salidas/estacion/65000')).toBe(1);
    await tick(30000);
    expect(gtfs()).toBe(2);
    expect(asked('/salidas/estacion/65000')).toBe(2);
  });
});
