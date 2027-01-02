// @vitest-environment jsdom
// #566, ADR-0039: bus boards and bus cards count down the timetable under one line while their feed is down. Fake clock and fetch;
// the EMT and MetroBus answers have their real shapes.
import React, { StrictMode } from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BusStopBoard from './BusStopBoard';
import ConnectingBusSection from './ConnectingBusSection';
import { clearEmtCache, emtOutages, emtRefusal } from '../services/emtArrivalService';
import { clearMetrobusCache } from '../services/metrobusArrivalService';
import { centreGesture, centreFetchPolicy } from '../utils/centrePinBuffer';

const h = vi.hoisted(() => ({ emtMinutes: [] }));
// Line 6 from stops 2261..2266 at the minutes of the test (the bundle stores each start as the step from the one before); an empty MetroBus bundle.
const calendar = { feedEnd: '20991231', dates: { 20261228: ['S'] }, stops: {} };
vi.mock('../services/stationTimetableData', async (orig) => ({
  ...(await orig()),
  loadStopTimetable: async () => ({
    calendar,
    lines: [2261, 2262, 2263, 2264, 2265, 2266].map((stop) => ({ line: '6', patterns: [{ h: 'Torrefiel', s: `${stop} 9999`, o: '0 3' }], starts: { S: { 0: h.emtMinutes.map((m, i) => m - (h.emtMinutes[i - 1] ?? 0)) } } })),
  }),
  loadMetrobusTimetable: async () => ({ calendar, lines: [] }),
}));

const NOON = 12 * 60;
const emtXml = (...minutes) => `<estimacion>${minutes.map((m) => `<bus><linea>6</linea><destino>Torrefiel</destino><minutos>${m} min.</minutos></bus>`).join('')}</estimacion>`;
const SENSE = '<estimacion><bus><linea>6</linea><error>SENSE ESTIMACIONS</error></bus></estimacion>';
const DECOY = '<estimacion><bus><error>Temporalment no disponible</error></bus></estimacion>';
const mbJson = (minutes) => JSON.stringify([{ line: '161', route: 'Paterna', estimations: [{ minutesToArrival: minutes, vehicleId: 1 }] }]);
const answer = (status, body) => ({ ok: status < 400, status, headers: new Headers(), text: async () => body });

let feed; // what each operator answers: a body, a status, or an Error to throw
let hidden;
let online;
const urls = (part) => fetch.mock.calls.map(([u]) => String(u)).filter((u) => u.includes(part));
const emtAsks = () => urls('getSAE').length;
const mbAsks = () => urls('/estimacion/').length;
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const setHidden = async (v) => { hidden = v; await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); };
const setOnline = async (v) => { online = v; await act(async () => { window.dispatchEvent(new Event(v ? 'online' : 'offline')); }); };
const lines = (c) => [...c.querySelectorAll('[data-testid="feed-down"]')].map((p) => p.textContent);
const times = (c) => [...c.querySelectorAll('.station-arrival-due')].map((td) => td.textContent);
const signs = (c, id = 'timetable-sign') => c.querySelectorAll(`[data-testid="${id}"]`).length;

const stop = { stopCode: '2261', stopName: 'Xàtiva', lines: ['6'], coordinates: [-0.37, 39.47] };
const shared = { ...stop, metrobusLines: ['161'] };
const board = (s = stop) => <BusStopBoard stop={s} theme="dark" onClose={() => {}} />;
const cards = (n) => [2261, 2262, 2263, 2264, 2265, 2266].slice(0, n).map((code) => ({ stopCode: String(code), stopName: `S${code}`, walkMin: 2, lines: ['6'] }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
  feed = { emt: emtXml(5), mb: '[]' };
  hidden = false;
  online = true;
  h.emtMinutes = [NOON + 10, NOON + 30, NOON + 90];
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const mb = String(url).includes('softour');
    if (String(url).includes('/times')) return answer(200, '{}');
    const a = mb ? feed.mb : feed.emt;
    if (a instanceof Error) throw a;
    return typeof a === 'number' ? answer(a, '') : answer(200, a);
  }));
  clearEmtCache(); clearMetrobusCache(); centreFetchPolicy.reset();
});
afterEach(() => { cleanup(); act(() => { centreGesture.setMoving(false); centreGesture.setActive(false); }); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('bus stop board', () => {
  it('counts the timetable down from the first failed try, and no old live minutes stay', async () => {
    const { container } = render(board());
    await tick(100);
    expect(times(container)[0]).toContain('5');
    feed.emt = new Error('down');
    await tick(20000);
    expect(lines(container)).toEqual(['Feed is down']);
    expect(times(container)).toEqual(['10min', '30min', '13:30']);
    expect(signs(container)).toBe(3);
    expect(signs(container, 'live') + signs(container, 'not-live')).toBe(0);
    await tick(60000);
    expect(times(container)[0]).toBe('9min');
  });

  it('tries once, 3 times more 3 s apart, then once a minute; buses bring the live rows and the 20 s refresh back', async () => {
    feed.emt = new Error('down');
    const { container } = render(board());
    await tick(100);
    expect(emtAsks()).toBe(1);
    for (const n of [2, 3, 4]) { await tick(3000); expect(emtAsks()).toBe(n); }
    await tick(59000);
    expect(emtAsks()).toBe(4);
    await tick(1000);
    expect(emtAsks()).toBe(5);
    feed.emt = emtXml(5);
    await tick(60000);
    expect(lines(container)).toEqual([]);
    expect(signs(container, 'live')).toBe(1);
    const n = emtAsks();
    await tick(20000);
    expect(emtAsks()).toBe(n + 1);
  });

  it.each([
    ['SENSE ESTIMACIONS', SENSE, 'No live buses', 4],
    ['an empty body', '', 'Feed is down', 4],
    ['the decoy page', DECOY, 'Feed is down', 1],
    ['a block', 403, 'Feed is down', 1],
    ['a 429', 429, 'Feed is down', 1],
  ])('%s: "%s" line, %s tries in the first 10 s', async (_, body, text, tries) => {
    feed.emt = body;
    const { container } = render(board());
    await tick(10000);
    expect(lines(container)).toEqual([text]);
    expect(signs(container)).toBe(3);
    expect(emtAsks()).toBe(tries);
  });

  it('starts no quick retry during the refusal backoff, and sends nothing', async () => {
    emtRefusal.recordFailure('blocked', '1');
    emtRefusal.recordFailure('blocked', '2');
    const { container } = render(board());
    await tick(10000);
    expect(lines(container)).toEqual(['Feed is down']);
    expect(emtAsks()).toBe(0);
  });

  it('a MetroBus [] says "No live buses"', async () => {
    const { container } = render(board({ ...stop, stopCode: '9001', lines: ['161'], network: 'metrobus' }));
    await tick(10000);
    expect(lines(container)).toEqual(['No live buses']);
    expect(mbAsks()).toBe(4);
  });

  it('sends nothing while hidden or offline, and says "You\'re offline"', async () => {
    feed.emt = new Error('down');
    const { container } = render(board());
    await tick(100);
    await setHidden(true);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    await setHidden(false);
    await setOnline(false);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    expect(lines(container)).toEqual(["You're offline"]);
    feed.emt = emtXml(5);
    await setOnline(true);
    await tick(100);
    expect(lines(container)).toEqual([]);
  });

  it('lists the next 5 of the Service Day when none leaves within 2 h', async () => {
    h.emtMinutes = [1, 2, 3, 4, 5, 6].map((n) => NOON + 180 + n);
    feed.emt = SENSE;
    const { container } = render(board());
    await tick(100);
    expect(times(container)).toEqual(['15:01', '15:02', '15:03', '15:04', '15:05']);
  });

  it('after the last departure an empty answer is "End of service" without the line; an error keeps the line beside it', async () => {
    h.emtMinutes = [NOON - 60];
    feed.emt = SENSE;
    const empty = render(board());
    await tick(100);
    expect(empty.container.textContent).toContain('End of service');
    expect(lines(empty.container)).toEqual([]);
    cleanup(); clearEmtCache();
    feed.emt = new Error('down');
    const failed = render(board());
    await tick(100);
    expect(failed.container.textContent).toContain('End of service');
    expect(lines(failed.container)).toEqual(['Feed is down']);
  });
});

describe('Shared Stop board', () => {
  it('keeps the live rows of one network beside the timetable rows of the other, in time order, and names the one that fails', async () => {
    feed = { emt: new Error('down'), mb: mbJson(20) };
    const { container } = render(board(shared));
    await tick(100);
    expect(lines(container)).toEqual(['EMT: feed is down']);
    expect(times(container)).toEqual(['10min', '20min', '30min', '13:30']);
    expect([signs(container), signs(container, 'live')]).toEqual([3, 1]);
  });

  it('has one line without a name when both are in the same state, and two named ones when they differ', async () => {
    feed = { emt: SENSE, mb: '[]' };
    const same = render(board(shared));
    await tick(100);
    expect(lines(same.container)).toEqual(['No live buses']);
    cleanup(); clearEmtCache(); clearMetrobusCache();
    feed = { emt: new Error('down'), mb: '[]' };
    const differ = render(board(shared));
    await tick(100);
    expect(lines(differ.container)).toEqual(['EMT: feed is down', 'MetroBus: no live buses']);
  });
});

describe('bus cards', () => {
  const section = (n, props) => <ConnectingBusSection feeders={cards(n)} {...props} />;

  it('retries only the stops that load, then asks no more once buses answer', async () => {
    feed.emt = new Error('down');
    const { container } = render(section(6));
    await tick(100);
    expect(emtAsks()).toBe(4);
    expect(lines(container)).toEqual(Array(4).fill('Feed is down'));
    await tick(9000);
    expect(emtAsks()).toBe(16);
    expect(urls('parada=2265')).toHaveLength(0);
    feed.emt = emtXml(5);
    await tick(60000);
    expect(emtAsks()).toBe(20);
    expect(lines(container)).toEqual([]);
    expect(signs(container, 'live')).toBe(4);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(20);
  });

  it('sends nothing while the map moves, and retries inside the centre pin budget', async () => {
    feed.emt = new Error('down');
    act(() => centreGesture.setActive(true));
    render(section(4, { stationCoords: stop.coordinates }));
    await tick(100);
    expect(emtAsks()).toBe(4);
    act(() => centreGesture.setMoving(true));
    await tick(5 * 60000);
    expect(emtAsks()).toBe(4);
    act(() => { centreGesture.setMoving(false); });
    for (let i = 0; i < 30; i += 1) centreFetchPolicy.take(); // use the budget up
    const before = emtAsks();
    await tick(1000);
    expect(emtAsks()).toBe(before);
    await tick(10000);
    expect(emtAsks()).toBeGreaterThan(before);
  });

  it('says "You\'re offline" with the timetable, sends nothing, and comes back with the connection', async () => {
    const { container } = render(section(1));
    await tick(100);
    await setOnline(false);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    expect(lines(container)).toEqual(["You're offline"]);
    expect(signs(container)).toBeGreaterThan(0);
    await setOnline(true);
    await tick(100);
    expect(lines(container)).toEqual([]);
    expect(signs(container, 'live')).toBe(1);
  });
});

describe('a card whose last live bus has left (#566)', () => {
  const section = (feeders = cards(1), props) => <ConnectingBusSection feeders={feeders} {...props} />;
  const leave = async (minutes = 25) => { vi.setSystemTime(Date.now() + minutes * 60000); await tick(1100); };
  const dots = (c) => c.querySelectorAll('[data-testid="feeder-card"] .wave-dots').length;
  const liveCard = async (feeders, props) => { const view = render(section(feeders, props)); await tick(100); expect(signs(view.container, 'live')).toBeGreaterThan(0); return view; };

  it('asks its operator and counts the timetable down when that fails', async () => {
    const { container } = await liveCard();
    h.emtMinutes = [NOON + 40, NOON + 50];
    feed.emt = new Error('down');
    await leave();
    expect(emtAsks()).toBe(2);
    expect(lines(container)).toEqual(['Feed is down']);
    expect(signs(container)).toBe(2);
    await tick(9000);
    expect(emtAsks()).toBe(5);
  });

  it('shows the dots until the answer, then the live rows, and asks no more', async () => {
    const { container } = await liveCard();
    let reply;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { reply = resolve; }));
    await leave();
    expect(dots(container)).toBeGreaterThan(0);
    await act(async () => { reply(answer(200, emtXml(5))); });
    await tick(100);
    expect([dots(container), signs(container, 'live'), lines(container).length]).toEqual([0, 1, 0]);
    await tick(5 * 60000 - 2000);
    expect(emtAsks()).toBe(2);
  });

  it('keeps to the series when the answer has no buses', async () => {
    const { container } = await liveCard();
    feed.emt = SENSE;
    await leave();
    await tick(9000);
    expect(emtAsks()).toBe(5);
    expect(lines(container)).toEqual(['No live buses']);
    await tick(59000);
    expect(emtAsks()).toBe(5);
    await tick(2000);
    expect(emtAsks()).toBe(6);
  });

  it('after the last departure says "End of service" and asks once', async () => {
    const { container } = await liveCard();
    h.emtMinutes = [NOON - 60];
    feed.emt = SENSE;
    await leave();
    await tick(5 * 60000);
    expect(container.textContent).toContain('End of service');
    expect(emtAsks()).toBe(2);
  });

  it('asks only the network of a Shared Stop that ran out', async () => {
    feed = { emt: emtXml(5), mb: mbJson(60) };
    const { container } = await liveCard([{ ...shared, walkMin: 2 }]);
    feed.emt = new Error('down');
    await leave(10);
    expect([emtAsks(), mbAsks()]).toEqual([2, 1]);
    expect(lines(container)).toEqual(['EMT: feed is down']);
  });

  it('sends nothing while the page is hidden, the phone offline or the map moving', async () => {
    act(() => centreGesture.setActive(true));
    await liveCard(cards(1), { stationCoords: stop.coordinates });
    act(() => centreGesture.setMoving(true));
    await leave();
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    expect(document.querySelector('[data-testid="feeder-card"] .wave-dots')).not.toBeNull(); // waiting for the map
    await setOnline(false);
    await tick(5 * 60000);
    await setHidden(true);
    await setOnline(true);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    await setHidden(false);
    await tick(5 * 60000);
    expect(emtAsks()).toBe(1);
    act(() => centreGesture.setMoving(false));
    await tick(2000);
    expect(emtAsks()).toBeGreaterThan(1); // the section's own fetch of the new position may come too
  });
});

it('a card opened in a remembered outage gets its retries under StrictMode (#566)', async () => {
  emtOutages.set('2261', false);
  feed.emt = new Error('down');
  render(<StrictMode><ConnectingBusSection feeders={cards(1)} /></StrictMode>);
  await tick(10000);
  expect(emtAsks()).toBeGreaterThanOrEqual(4);
});
