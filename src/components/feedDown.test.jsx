// @vitest-environment jsdom
// #559 (ADR-0038): the feed of an open Station board fails. Public interfaces only: the board, fake clock and fetch.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import arrivalStore, { MAJOR_STATIONS, STRATEGIC_HUBS } from '../services/arrivalStore';
import { loadStationTimetable } from '../services/stationTimetableData';
import { countdownHeat } from '../utils/countdownHeat';
import StationPanel from './StationPanel';

let current = null; // the notices in force, for the nights of ADR-0033
vi.mock('../services/useServiceStatus', async (orig) => {
  const real = await orig();
  return { ...real, useCurrentNotices: (...args) => { const own = real.useCurrentNotices(...args); return current ?? own; } };
});
vi.mock('../services/stationTimetableData', async (orig) => ({ ...(await orig()), loadStationTimetable: vi.fn() }));

// Xàtiva, Monday 12:00. Departures at 12:02, 12:08, 12:09 and 13:19.
const timetable = {
  calendar: { feedEnd: '20991231', dates: { 20270104: ['S'] }, stops: { X: 'Xàtiva', Y: 'Colón' } },
  lines: [{ line: '3', patterns: [{ h: 'Rafelbunyol', s: 'X Z', o: '0 3' }], starts: { S: { 0: [722, 6, 1, 70] } } }],
};
const NOON = new Date('2027-01-04T12:00:00+01:00').getTime();
const xativa = { properties: { name: 'Xàtiva', lines: ['3'], apiId: 14 }, geometry: { coordinates: [0, 0] } };
const colon = { properties: { name: 'Colón', lines: ['3'], apiId: 15 }, geometry: { coordinates: [1, 1] } };

const answer = (status, body) => ({ ok: status < 400, status, headers: new Headers(), text: async () => JSON.stringify(body) });
const feed = { status: 502 };
const good = { previsiones: [{ line: 3, trains: [{ destino: 'Aeroport', seconds: 325 }] }] };
const asked = (id = 14) => fetch.mock.calls.filter(([u]) => String(u).endsWith(`/${id}`)).length;
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const board = (station = xativa) => <StationPanel station={station} theme="dark" onClose={() => {}} />;

let hidden = false;
let online = true;
const setHidden = (v) => { hidden = v; return act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); };
const setOnline = (v) => { online = v; return act(async () => { window.dispatchEvent(new Event(v ? 'online' : 'offline')); }); };

const line = (c) => c.querySelector('[data-testid="feed-down"]')?.textContent ?? null;
const signs = (c, id) => c.querySelectorAll(`[data-testid="${id}"]`).length;
const rows = (c) => [...c.querySelectorAll('.station-arrival-row')].map((r) => r.querySelector('.station-arrival-due').textContent);

// An answer already in Arrival Memory, heard `ageSec` ago, due in `dueSec`.
const remember = (ageSec, dueSec = 300) => arrivalStore.memory.set('14', {
  stationId: 14, stationName: 'Xàtiva', fetchedAt: Date.now() - ageSec * 1000, fetchError: null,
  arrivals: [{ line: '3', destination: 'Aeroport', targetTimestamp: Date.now() + dueSec * 1000, isLive: true }],
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  hidden = false; online = true; feed.status = 502; current = null;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  loadStationTimetable.mockImplementation(async () => timetable);
  arrivalStore.notifyPending = false; // a flush lost with an earlier test's clock
  arrivalStore.memory.clear(); arrivalStore.inFlightRequests.clear(); arrivalStore.outages.clear(); arrivalStore.rateLimitedUntil = 0; arrivalStore.resetApiRefusal();
  vi.stubGlobal('fetch', vi.fn(async () => answer(feed.status, feed.status < 400 ? good : {})));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('tries once, retries 3 times 3 s apart, then once a minute, and the first good answer brings back live rows', async () => {
  const { container } = render(board());
  await tick(10);
  expect(asked()).toBe(1);
  await tick(2900);
  expect(asked()).toBe(1);
  for (const n of [2, 3, 4]) { await tick(3000); expect(asked()).toBe(n); }
  await tick(56000);
  expect(asked()).toBe(4);
  await tick(1200);
  expect(asked()).toBe(5);
  await tick(10000); // one try each, no quick retries
  expect(asked()).toBe(5);
  feed.status = 200;
  await tick(50100);
  expect(asked()).toBe(6);
  expect(line(container)).toBeNull();
  expect(signs(container, 'timetable-sign')).toBe(0);
  expect(signs(container, 'live')).toBe(1);
  expect(container.textContent).toContain('Aeroport');
});

it('gives up an attempt without an answer after 4 s and counts the 3 s from then', async () => {
  vi.stubGlobal('fetch', vi.fn((u, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))));
  render(board());
  await tick(6900);
  expect(asked()).toBe(1);
  await tick(200);
  expect(asked()).toBe(2);
});

it.each([429, 403])('starts no quick retries after a %i', async (status) => {
  feed.status = status;
  const { container } = render(board());
  await tick(30000);
  expect(asked()).toBe(1);
  expect(line(container)).toBe('Feed is down');
  await tick(31000);
  expect(asked()).toBe(2);
});

it('starts no quick retries while the refusal backoff holds', async () => {
  arrivalStore.refusal.recordFailure('blocked', '1');
  arrivalStore.refusal.recordFailure('blocked', '2');
  const { container } = render(board());
  await tick(20000);
  expect(asked()).toBe(0);
  expect(line(container)).toBe('Feed is down');
});

it('cancels the retries when the board closes or another Station opens', async () => {
  const { rerender, unmount } = render(board());
  await tick(3100);
  expect(asked()).toBe(2);
  rerender(board(colon));
  await tick(9100);
  expect(asked()).toBe(2);
  expect(asked(15)).toBe(4);
  unmount();
  await tick(200000);
  expect(asked(15)).toBe(4);
});

it('asks nothing while hidden and starts a new series on return', async () => {
  render(board());
  await tick(3100);
  await setHidden(true);
  await tick(200000);
  expect(asked()).toBe(2);
  await setHidden(false);
  await tick(10);
  expect(asked()).toBe(3);
  await tick(9100);
  expect(asked()).toBe(6);
});

it('replaces older live rows with Scheduled Departures at the first failure', async () => {
  remember(85);
  const { container } = render(board());
  await tick(100);
  expect(asked()).toBe(1);
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).not.toContain('Aeroport');
  expect(container.textContent).not.toContain('next 2 h'); // the "From timetable" heading
  expect(signs(container, 'live') + signs(container, 'not-live')).toBe(0);
  expect(rows(container)).toHaveLength(4);
  expect(signs(container, 'timetable-sign')).toBe(4);
});

it('shows the timetable after the first failure when there are no live rows', async () => {
  const { container } = render(board());
  await tick(100);
  expect(asked()).toBe(1);
  expect(line(container)).toBe('Feed is down');
  expect(signs(container, 'timetable-sign')).toBe(4);
  expect(container.textContent).not.toContain("Live times aren't loading");
  expect(container.querySelector('[data-testid="arrivals-loading"]')).toBeNull();
});

it('counts Scheduled Departures down like live rows, and drops the ones that have passed', async () => {
  const { container } = render(board());
  await tick(1000);
  expect(rows(container)).toEqual(['2min', '8min', '9min', '13:19']);
  const first = container.querySelector('.station-arrival-due');
  const rgb = (hex) => `rgb(${hex.slice(1).match(/../g).map((h) => parseInt(h, 16)).join(', ')})`;
  expect(first.style.color).toBe(rgb(countdownHeat(119, 'dark')));
  await tick(100000);
  expect(rows(container)[0]).toBe('Arriving');
  await tick(40000); // 20 s past 12:02 the departure leaves
  expect(rows(container)).toHaveLength(3);
});

it('tells a screen reader the line once, and that each time comes from the timetable', async () => {
  feed.status = 200;
  const { container } = render(board());
  await tick(100);
  const regions = [...container.querySelectorAll('[aria-live="polite"]')]; // those that stand before the feed fails
  feed.status = 502;
  await tick(90000);
  const status = container.querySelector('[data-testid="feed-down"]').closest('[aria-live="polite"]');
  expect(regions).toContain(status);
  const node = status.firstChild;
  await tick(5000);
  expect(status.firstChild).toBe(node);
  expect(container.querySelector('[data-testid="timetable-sign"]').getAttribute('aria-label')).toBe('Timetable');
});

it('says "You\'re offline" while the device has no connection and asks at once when it returns', async () => {
  online = false;
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe("You're offline");
  await tick(20000);
  expect(asked()).toBe(0);
  feed.status = 200;
  await setOnline(true);
  await tick(10);
  expect(asked()).toBe(1);
  expect(line(container)).toBeNull();
});

it('follows a change of connection in the text', async () => {
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('Feed is down');
  await setOnline(false);
  expect(line(container)).toBe("You're offline");
  await setOnline(true);
  await tick(10);
  expect(line(container)).toBe('Feed is down');
});

it('shows the line, and no loading dots, when the timetable cannot load either', async () => {
  loadStationTimetable.mockImplementation(async () => { throw new Error('offline'); });
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('Feed is down');
  expect(container.querySelector('[data-testid="arrivals-loading"]')).toBeNull();
  expect(container.textContent).toContain('The timetable could not be loaded.');
});

it('leaves "End of service" as it was while the feed answers', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  vi.stubGlobal('fetch', vi.fn(async () => answer(200, { previsiones: [] })));
  const { container } = render(board());
  await tick(10000);
  expect(container.textContent).toContain('End of service');
  expect(line(container)).toBeNull();
});

it('returns to live rows when the background sweep hears the Station first', async () => {
  const { container } = render(board());
  await tick(10000);
  expect(line(container)).not.toBeNull();
  feed.status = 200;
  await act(async () => { await arrivalStore.getStationArrivals(xativa.properties); await vi.advanceTimersByTimeAsync(100); });
  expect(line(container)).toBeNull();
  expect(signs(container, 'live')).toBe(1);
});

it('the sweep, the map and route planning send no more requests than before in an outage', async () => {
  const swept = new Set([...STRATEGIC_HUBS, ...MAJOR_STATIONS].map((s) => s.id)).size;
  const sweep = arrivalStore.syncNetwork();
  await vi.advanceTimersByTimeAsync(60000);
  await sweep;
  expect(fetch).toHaveBeenCalledTimes(2 * swept);
  fetch.mockClear();
  const one = arrivalStore.getStationArrivals({ name: 'Xàtiva' }); // how the map and the planner ask
  await vi.advanceTimersByTimeAsync(10000);
  await one;
  expect(fetch).toHaveBeenCalledTimes(2);
});

const hangFeed = () => vi.stubGlobal('fetch', vi.fn((u, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))));
const allSigns = (c) => signs(c, 'live') + signs(c, 'not-live') + signs(c, 'timetable-sign');

it('shows the line and "End of service", and no late live row, when the feed fails after the last departure', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  remember(85, 600);
  const { container } = render(board());
  await tick(10000);
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).toContain('End of service');
  expect(container.textContent).not.toContain('Aeroport');
  expect(allSigns(container)).toBe(0);
});

it('remembers the outage of a Station: a reopened board shows the timetable at once and tries again', async () => {
  remember(85);
  const first = render(board());
  await tick(10000);
  first.unmount();
  const before = asked();
  const { container } = render(board());
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).not.toContain('Aeroport');
  await tick(9100);
  expect(asked() - before).toBe(4);
  expect(signs(container, 'live')).toBe(0);
});

it('forgets the outage on the next good answer, also one heard while the board is closed', async () => {
  const first = render(board());
  await tick(10000);
  first.unmount();
  feed.status = 200;
  await act(async () => { await arrivalStore.getStationArrivals(xativa.properties); });
  await tick(100000); // that answer is old by now, so the next board must ask
  hangFeed();
  const { container } = render(board());
  expect(line(container)).toBeNull(); // before its own first try has answered
});

it('puts no sign on rows already old when the series starts, and changes to the timetable at the first failure', async () => {
  hangFeed();
  remember(200);
  const { container } = render(board());
  await tick(1000);
  expect(container.textContent).toContain('Aeroport');
  expect(allSigns(container)).toBe(0);
  await tick(3100);
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).not.toContain('Aeroport');
});

it('puts no green signal on rows that grew old on a hidden page', async () => {
  remember(5, 900);
  const { container } = render(board());
  await tick(100);
  expect(signs(container, 'live')).toBe(1);
  await setHidden(true);
  await tick(200000);
  hangFeed();
  await setHidden(false);
  expect(container.textContent).toContain('Aeroport');
  expect(allSigns(container)).toBe(0);
});

it('shows "You\'re offline" and the timetable at once over live rows, and live rows again once online', async () => {
  feed.status = 200;
  remember(5);
  const { container } = render(board());
  await tick(100);
  await setOnline(false);
  expect(line(container)).toBe("You're offline");
  expect(container.textContent).not.toContain('Aeroport');
  expect(signs(container, 'live')).toBe(0);
  await tick(100000);
  expect(asked()).toBe(0);
  await setOnline(true);
  await tick(100);
  expect(asked()).toBe(1);
  expect(line(container)).toBeNull();
  expect(signs(container, 'live')).toBe(1);
});

it('sends nothing on a change of connection while the page is hidden', async () => {
  render(board());
  await tick(3100);
  await setHidden(true);
  await setOnline(false);
  await setOnline(true);
  await tick(200000);
  expect(asked()).toBe(2);
  await setHidden(false);
  await tick(10);
  expect(asked()).toBe(3);
});

it('shows the next 5 Scheduled Departures when none leaves within 2 h', async () => {
  loadStationTimetable.mockImplementation(async () => ({ ...timetable, lines: [{ ...timetable.lines[0], starts: { S: { 0: [720, 10, 10, 10, 10, 10, 10] } } }] }));
  vi.setSystemTime(new Date('2027-01-04T04:30:00+01:00'));
  const { container } = render(board());
  await tick(100);
  expect(rows(container)).toEqual(['12:00', '12:10', '12:20', '12:30', '12:40']);
});

it('says there are no more trains rather than show an empty board', async () => {
  vi.setSystemTime(new Date('2027-01-04T13:25:00+01:00')); // after 13:19, before "End of service"
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).toContain('No more trains this day');
});

it('asks a good open board every 75 s, as before: a check just inside the memory pause costs nothing', async () => {
  const at = [];
  vi.stubGlobal('fetch', vi.fn((u) => { if (String(u).endsWith('/14')) at.push(Math.round((Date.now() - NOON) / 1000)); return new Promise((r) => setTimeout(() => r(answer(200, good)), 400)); }));
  render(board());
  await tick(180000);
  expect(at).toEqual([0, 75, 150]);
});

it('keeps "You\'re offline" after the connection returns, until the first try has answered', async () => {
  online = false;
  const { container } = render(board());
  await tick(100);
  hangFeed();
  await setOnline(true);
  await tick(3900);
  expect(line(container)).toBe("You're offline");
  await tick(200);
  expect(line(container)).toBe('Feed is down');
});

it.each([
  ['all night', { kind: 'allNight', days: ['2027-01-04'], lines: ['3'] }, 'Runs all night · night times are not in the timetable'],
  ['longer service', { kind: 'special', longer: true, days: ['2027-01-04'], lines: ['3'] }, 'Special timetable · the times here may differ'],
])('does not say "No more trains" on a night with %s', async (_, notice, text) => {
  current = [notice];
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('Feed is down');
  expect(container.textContent).toContain(text);
  expect(container.textContent).not.toContain('No more trains');
  expect(container.textContent).not.toContain('End of service');
});

// #560: the metro cards at a pin. Colón (15) and Xàtiva (16) are the two Stations within walking reach of this point.
const pin = { isPin: true, properties: { name: 'Map Ping' }, geometry: { coordinates: [-0.3741513938, 39.468666076649995] } };
const both = { ...timetable, lines: [{ ...timetable.lines[0], patterns: [{ h: 'Rafelbunyol', s: 'X Y Z', o: '0 2 3' }] }] };
const card = (c, name) => [...c.querySelectorAll('[data-testid="metro-card"]')].find((el) => el.textContent.includes(name));
const feedBy = (status) => vi.stubGlobal('fetch', vi.fn(async (u) => {
  const s = status[String(u).split('/').at(-1)] ?? 200;
  return answer(s, s < 400 ? good : {});
}));
const openPin = async (ms = 100) => {
  loadStationTimetable.mockImplementation(async () => both);
  const view = render(board(pin));
  await tick(ms);
  return view;
};
// "All" has no signs (#578): the Metro tab shows them.
const metroTab = (c) => act(async () => { c.querySelectorAll('[role="tab"]')[1].click(); });

it('lets one card be down while its neighbour is live, with 3 retries and live rows again after', async () => {
  const status = { 16: 502 };
  feedBy(status);
  const { container } = await openPin();
  const xat = () => card(container, 'Xàtiva');
  const col = () => card(container, 'Colón');
  expect(line(xat())).toBe('Feed is down');
  expect(allSigns(container)).toBe(0);
  await metroTab(container);
  expect(line(xat())).toBe('Feed is down');
  expect(signs(xat(), 'timetable-sign')).toBe(3);
  expect(signs(xat(), 'live') + signs(xat(), 'not-live')).toBe(0);
  expect(line(col())).toBeNull();
  expect(signs(col(), 'live')).toBe(1);
  expect(signs(col(), 'timetable-sign')).toBe(0);
  for (const n of [2, 3, 4]) { await tick(3000); expect(asked(16)).toBe(n); }
  await tick(30000);
  expect(asked(16)).toBe(4);
  expect(asked(15)).toBe(1);
  status[16] = 200;
  await tick(31000);
  expect(line(xat())).toBeNull();
  expect(signs(xat(), 'live')).toBe(1);
  expect(signs(xat(), 'timetable-sign')).toBe(0);
});

it('asks each Station of a healthy pin sheet every 75 s, as before', async () => {
  const at = { 15: [], 16: [] };
  vi.stubGlobal('fetch', vi.fn((u) => { at[String(u).split('/').at(-1)]?.push(Math.round((Date.now() - NOON) / 1000)); return new Promise((r) => setTimeout(() => r(answer(200, good)), 400)); }));
  await openPin(180000);
  expect(at).toEqual({ 15: [0, 75, 150], 16: [0, 75, 150] });
  expect(fetch.mock.calls.filter(([u]) => String(u).includes('prevision'))).toHaveLength(6);
});

it('replaces live rows on a card at the first failure, and never shows the dotted signal', async () => {
  feed.status = 200;
  const { container } = await openPin();
  feedBy({ 15: 502, 16: 502 });
  await tick(60000); // this mock answers at once, so the card asks again at 60 s
  expect(line(card(container, 'Xàtiva'))).toBe('Feed is down');
  expect(signs(container, 'not-live') + signs(container, 'live')).toBe(0);
});

it('says "You\'re offline" on each card without a connection', async () => {
  online = false;
  const { container } = await openPin();
  expect([...container.querySelectorAll('[data-testid="metro-card"] [data-testid="feed-down"]')].map((p) => p.textContent)).toEqual(["You're offline", "You're offline"]);
  expect(asked(15) + asked(16)).toBe(0);
});

it('words an empty down card by the timetable, and "End of service" stays', async () => {
  vi.setSystemTime(new Date('2027-01-04T13:25:00+01:00'));
  const { container } = await openPin();
  expect(card(container, 'Xàtiva').textContent).toContain('No more trains this day');
  cleanup();
  arrivalStore.memory.clear(); arrivalStore.outages.clear(); arrivalStore.resetApiRefusal();
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  const later = await openPin();
  expect(card(later.container, 'Xàtiva').textContent).toContain('End of service');
  expect(line(card(later.container, 'Xàtiva'))).toBe('Feed is down');
});

// #563: an answer without trains is a failed try, unless the timetable says service is over.
const NONE = { previsiones: [] };
const emptyFeed = (status) => vi.stubGlobal('fetch', vi.fn(async (u) => {
  const s = status[String(u).split('/').at(-1)];
  return typeof s === 'number' ? answer(s, {}) : answer(200, s === 'empty' ? NONE : good);
}));

it('treats an answer without trains as a failed try: down at once, 3 retries that really ask, then one a minute', async () => {
  const status = { 14: 'empty' };
  emptyFeed(status);
  const { container } = render(board());
  await tick(100);
  expect(asked()).toBe(1);
  expect(line(container)).toBe('No live trains');
  expect(signs(container, 'timetable-sign')).toBe(4);
  expect(container.textContent).not.toContain('Check the timetable');
  expect(container.textContent).not.toContain('next 2 h');
  for (const n of [2, 3, 4]) { await tick(3000); expect(asked()).toBe(n); }
  await tick(50000);
  expect(asked()).toBe(4);
  await tick(12000);
  expect(asked()).toBe(5);
  status[14] = 'trains';
  await tick(61000);
  expect(asked()).toBe(6);
  expect(line(container)).toBeNull();
  expect(signs(container, 'live')).toBe(1);
});

it('asks again when Arrival Memory already holds an empty answer', async () => {
  emptyFeed({ 14: 'empty' });
  await arrivalStore.getStationArrivals(xativa.properties); // the sweep, just before
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('No live trains');
  expect(asked()).toBe(1);
  await tick(3000);
  expect(asked()).toBe(2);
});

it('does not end an outage on an empty answer heard by the sweep, but does on one with trains', async () => {
  const status = { 14: 'empty' };
  emptyFeed(status);
  const { container } = render(board());
  await tick(70000);
  arrivalStore.memory.clear();
  await act(async () => { await arrivalStore.getStationArrivals(xativa.properties); await vi.advanceTimersByTimeAsync(100); });
  expect(line(container)).toBe('No live trains');
  status[14] = 'trains';
  arrivalStore.memory.clear();
  await act(async () => { await arrivalStore.getStationArrivals(xativa.properties); await vi.advanceTimersByTimeAsync(100); });
  expect(line(container)).toBeNull();
});

it('treats an answer whose trains have all left as one without trains', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => answer(200, { previsiones: [{ line: 3, trains: [{ destino: 'Aeroport', seconds: -600 }] }] })));
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('No live trains');
});

it('says "End of service", without the line and without quick retries, when the timetable says service is over', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  emptyFeed({ 14: 'empty' });
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBeNull();
  expect(container.textContent).toContain('End of service');
  await tick(59000);
  expect(asked()).toBe(1); // no quick retry, and the memory pause holds
  await tick(241000);
  expect(asked()).toBe(6); // one a minute, as a good board when FGV answers at once
  expect(line(container)).toBeNull();
});

it('waits for the timetable before it says either thing about an empty answer', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  let load;
  const loading = new Promise((r) => { load = r; });
  loadStationTimetable.mockImplementation(() => loading);
  emptyFeed({ 14: 'empty' });
  const { container } = render(board());
  await tick(2000);
  expect(line(container)).toBeNull();
  expect(container.textContent).not.toContain('End of service');
  expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
  await act(async () => { load(timetable); });
  await tick(100);
  expect(line(container)).toBeNull();
  expect(container.textContent).toContain('End of service');
});

it('goes from "End of service" to live rows when trains come back', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  const status = { 14: 'empty' };
  emptyFeed(status);
  const { container } = render(board());
  await tick(100);
  status[14] = 'trains';
  await tick(76000);
  expect(line(container)).toBeNull();
  expect(signs(container, 'live')).toBe(1);
});

it('keeps an empty card down beside a live one, then brings it back', async () => {
  const status = { 16: 'empty' };
  emptyFeed(status);
  const { container } = await openPin();
  await metroTab(container);
  expect(line(card(container, 'Xàtiva'))).toBe('No live trains');
  expect(signs(card(container, 'Xàtiva'), 'timetable-sign')).toBe(3);
  expect(line(card(container, 'Colón'))).toBeNull();
  await tick(9100);
  expect(asked(16)).toBe(4);
  expect(asked(15)).toBe(1);
  status[16] = 'trains';
  await tick(61000);
  expect(line(card(container, 'Xàtiva'))).toBeNull();
  expect(signs(card(container, 'Xàtiva'), 'live')).toBe(1);
});

it('says the feed is down within 15 s of the last live row leaving', async () => {
  let trains = [{ destino: 'Aeroport', seconds: 20 }];
  vi.stubGlobal('fetch', vi.fn(async (u) => { const body = { previsiones: [{ line: 3, trains }] }; if (String(u).endsWith('/14')) trains = []; return answer(200, body); }));
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBeNull();
  await tick(40000);
  expect(line(container)).toBe('No live trains');
  expect(signs(container, 'timetable-sign')).toBe(4);
});

it('asks FGV when the remembered trains have all left, and lets only that answer decide', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => answer(200, { previsiones: [{ line: 3, trains: [{ destino: 'Aeroport', seconds: 45 }] }] })));
  const { container } = render(board()); // leaves at 40 s, inside the memory pause
  await tick(100);
  for (let i = 0; i < 60; i++) { await tick(1000); expect(line(container)).toBeNull(); }
  expect(asked()).toBe(2);
  expect(signs(container, 'live')).toBe(1);
});

it('asks about once a minute after "End of service", not at every check', async () => {
  vi.setSystemTime(new Date('2027-01-04T23:30:00+01:00'));
  vi.stubGlobal('fetch', vi.fn(async () => answer(200, { previsiones: [] })));
  render(board());
  await tick(300100);
  expect(asked()).toBe(6);
});

it('drops the line as soon as "End of service" shows, when the last answer was empty: board and cards', async () => {
  vi.setSystemTime(new Date('2027-01-04T13:28:30+01:00')); // service is over from 13:29 or 13:30
  vi.stubGlobal('fetch', vi.fn(async () => answer(200, { previsiones: [] })));
  const { container } = render(board());
  const cards = await openPin();
  expect(line(container)).toBe('No live trains');
  for (let i = 0; i < 100; i++) {
    await tick(1000);
    for (const c of [container, card(cards.container, 'Xàtiva')]) if (c.textContent.includes('End of service')) expect(line(c)).toBeNull();
  }
  expect(container.textContent).toContain('End of service');
  expect(line(container)).toBeNull();
  expect(card(cards.container, 'Xàtiva').textContent).toContain('End of service');
});

const signColour = (c) => c.querySelector('[data-testid="feed-down"] svg').style.stroke;

it('says "No live trains" with the same red sign for an answer without trains, and follows the latest answer', async () => {
  const status = { 14: 'empty' };
  emptyFeed(status);
  const { container } = render(board());
  await tick(100);
  expect(line(container)).toBe('No live trains');
  const red = signColour(container);
  expect(red).not.toBe('var(--text-secondary)');
  expect(signs(container, 'timetable-sign')).toBe(4);
  status[14] = 502;
  await tick(3100);
  expect(line(container)).toBe('Feed is down');
  expect(signColour(container)).toBe(red);
  status[14] = 'empty';
  await tick(3100);
  expect(line(container)).toBe('No live trains');
  status[14] = 'trains';
  await tick(3100);
  expect(line(container)).toBeNull();
  expect(signs(container, 'live')).toBe(1);
});

it.each([['empty', 'No live trains'], [502, 'Feed is down']])('a reopened board remembers the line after %s', async (status, text) => {
  emptyFeed({ 14: status });
  const first = render(board());
  await tick(10000);
  first.unmount();
  hangFeed();
  const { container } = render(board());
  expect(line(container)).toBe(text);
});

it('takes the line from an answer the sweep hears between two tries', async () => {
  const status = { 14: 502 };
  emptyFeed(status);
  const { container } = render(board());
  await tick(10000);
  const sweep = async (s) => {
    status[14] = s;
    await act(async () => {
      const heard = arrivalStore.getStationArrivals(xativa.properties, { forceRefresh: true, attempts: 1 });
      await vi.advanceTimersByTimeAsync(100);
      await heard;
    });
  };
  await sweep('empty');
  expect(line(container)).toBe('No live trains');
  await tick(31000); // past the refresh cooldown, before the next try of the board
  await sweep(502);
  expect(line(container)).toBe('Feed is down');
});

it('shows each card its own line: one empty beside one with an error', async () => {
  emptyFeed({ 16: 'empty', 15: 502 });
  const { container } = await openPin();
  expect(line(card(container, 'Xàtiva'))).toBe('No live trains');
  expect(line(card(container, 'Colón'))).toBe('Feed is down');
});
