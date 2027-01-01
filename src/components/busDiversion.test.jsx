// @vitest-environment jsdom
// #569, ADR-0039: a line EMT reports as diverted at a stop shows its timetable times with a red question mark. Fake clock and fetch;
// the EMT answers are the ones recorded at stop 2261.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BusStopBoard from './BusStopBoard';
import ConnectingBusSection from './ConnectingBusSection';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { clearEmtCache, fetchStopArrivals, getEmtDiverted } from '../services/emtArrivalService';
import { clearMetrobusCache } from '../services/metrobusArrivalService';
import { centreFetchPolicy } from '../utils/centrePinBuffer';

const h = vi.hoisted(() => ({ starts: {} }));
const calendar = { feedEnd: '20991231', dates: { 20261228: ['S'] }, stops: {} };
const line = (name, headsign) => ({ line: name, patterns: [{ h: headsign, s: '2261 9999', o: '0 3' }], get starts() { const m = h.starts[name] ?? []; return { S: { 0: m.map((v, i) => v - (m[i - 1] ?? 0)) } }; } });
vi.mock('../services/stationTimetableData', async (orig) => ({
  ...(await orig()),
  loadStopTimetable: async (ids) => ({ calendar, lines: [line('19', 'Est.del Nord'), line('58', 'Els Orriols')].filter((l) => ids.includes(l.line)) }),
  loadMetrobusTimetable: async () => ({ calendar, lines: [] }),
}));

const NOON = 12 * 60;
const HEAD = "<?xml version='1.0' encoding='UTF-8'?><estimacion parada=\"2261\"><solo_parada>";
const TAIL = '</solo_parada><parada_linea/><info/></estimacion>';
const LIVE19 = '<bus><linea>19</linea><destino><![CDATA[Est.del Nord]]></destino><minutos>5 min.</minutos><horaLlegada/><error/></bus><info/>';
const diverted = (error) => `<bus><linea>58</linea><destino><![CDATA[Els Orriols]]></destino><error>${error}</error></bus><info/>`;
const REAL = HEAD + LIVE19 + diverted('LÍNIA DESVIADA') + TAIL;
const ONLY_DIVERTED = HEAD + diverted('LÍNIA DESVIADA') + TAIL;
const NORMAL = HEAD + LIVE19 + TAIL;
const SENSE = `${HEAD}<bus><linea /><destino /><minutos /><horaLlegada /><error><![CDATA[SENSE ESTIMACIONS]]></error></bus><info/>${TAIL}`;

let feed;
const answer = (body) => ({ ok: true, status: 200, headers: new Headers(), text: async () => body });
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const lines = (c) => [...c.querySelectorAll('[data-testid="feed-down"], [data-testid="diversion"]')].map(text);
const rows = (c) => [...c.querySelectorAll('.station-arrival-row')].map((tr) => `${tr.cells[0].textContent} ${tr.cells[2].textContent}`);
const below = (c) => [...c.querySelectorAll('.station-timetable-row')].map((tr) => tr.cells[0].textContent);
const marks = (c) => c.querySelectorAll('[data-testid="diversion-sign"]');

const stop = { stopCode: '2261', stopName: 'Xàtiva', lines: ['19', '58'], coordinates: [-0.37, 39.47] };
const board = (s = stop) => <BusStopBoard stop={s} theme="dark" onClose={() => {}} />;
const card = (compact) => <ConnectingBusSection compact={compact} feeders={[{ ...stop, walkMin: 2 }]} />;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
  localStorage.clear();
  feed = { emt: REAL, mb: '[]' };
  h.starts = { 19: [NOON + 20], 58: [NOON + 12, NOON + 40, NOON + 180] };
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const mb = String(url).includes('softour');
    if (String(url).includes('/times')) return answer('{}');
    const a = mb ? feed.mb : feed.emt;
    if (a instanceof Error) throw a;
    return answer(a);
  }));
  clearEmtCache(); clearMetrobusCache(); centreFetchPolicy.reset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('EMT reader', () => {
  it.each([
    ['the recorded answer', 'LÍNIA DESVIADA'],
    ['CDATA', '<![CDATA[LÍNIA DESVIADA]]>'],
    ['the Spanish wording', 'LÍNEA DESVIADA'],
  ])('keeps the diverted lines from %s, and never as a row', async (_, error) => {
    feed.emt = HEAD + LIVE19 + diverted(error) + TAIL;
    const got = await fetchStopArrivals('2261');
    expect(got.map((a) => a.line)).toEqual(['19']);
    expect(getEmtDiverted('P-2261')).toEqual(['58']);
  });

  it('"SENSE ESTIMACIONS" is no diversion; a cached answer keeps it and a failed try shows none', async () => {
    feed.emt = SENSE;
    await fetchStopArrivals('2261');
    expect(getEmtDiverted('2261')).toEqual([]);
    feed.emt = REAL;
    await fetchStopArrivals('2261', { forceRefresh: true });
    await fetchStopArrivals('2261');
    expect(getEmtDiverted('2261')).toEqual(['58']);
    feed.emt = new Error('down');
    await fetchStopArrivals('2261', { forceRefresh: true });
    expect(getEmtDiverted('2261')).toEqual([]);
  });
});

describe('bus stop board', () => {
  it('lists the diverted line in time order, marked and quiet, once, under "Diversion"', async () => {
    const { container } = render(board());
    await tick(100);
    expect(rows(container)).toEqual(['19 5min', '58 12min', '58 40min']);
    expect(marks(container)).toHaveLength(2);
    expect(marks(container)[0].getAttribute('aria-label')).toBe('Diversion');
    expect(marks(container)[0].getAttribute('width')).toBe('16');
    const due = container.querySelectorAll('.station-arrival-due');
    expect(due[1].style.color).toBe('var(--text-secondary)');
    expect(due[0].style.color).not.toBe('var(--text-secondary)');
    expect(below(container)).not.toContain('58');
    expect(lines(container)).toEqual(['Diversion']);
    expect(container.querySelector('[data-testid="diversion"]').closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('drops it with the first answer without it, and shows none after a failed try', async () => {
    const { container } = render(board());
    await tick(100);
    feed.emt = NORMAL;
    await tick(20000);
    expect(marks(container)).toHaveLength(0);
    expect(lines(container)).toEqual([]);
    expect(below(container)).toContain('58');
    feed.emt = REAL;
    await tick(20000);
    expect(marks(container)).toHaveLength(2);
    feed.emt = new Error('down');
    await tick(20000);
    expect(marks(container)).toHaveLength(0);
    expect(lines(container)).toEqual(['Feed is down']);
    expect(container.querySelectorAll('[data-testid="timetable-sign"]').length).toBeGreaterThan(0);
  });

  it('with only diverted lines says "No live buses": the others have the calendar sign', async () => {
    feed.emt = ONLY_DIVERTED;
    const { container } = render(board());
    await tick(100);
    expect(lines(container)).toEqual(['Diversion', 'No live buses']);
    expect(rows(container)).toEqual(['58 12min', '19 20min', '58 40min']);
    expect(marks(container)).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid="timetable-sign"]')).toHaveLength(1);
  });

  it('adds no row and no word for a diverted line without timetable times', async () => {
    h.starts[58] = [NOON + 180];
    const { container } = render(board());
    await tick(100);
    expect(rows(container)).toEqual(['19 5min']);
    expect(lines(container)).toEqual([]);
  });

  it('marks only EMT rows at a Shared Stop', async () => {
    feed.mb = JSON.stringify([{ line: '58', route: 'Paterna', estimations: [{ minutesToArrival: 7, vehicleId: 1 }] }]);
    const { container } = render(board({ ...stop, metrobusLines: ['58'] }));
    await tick(100);
    expect(rows(container)).toEqual(['19 5min', '58 7min', '58 12min', '58 40min']);
    expect(marks(container)).toHaveLength(2);
  });

  it.each([['es', 'Desvío'], ['ca', 'Desviament']])('says it in %s', async (lang, word) => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    const { container } = render(<I18nProvider>{board()}</I18nProvider>);
    await tick(100);
    expect(lines(container)).toEqual([word]);
    expect(marks(container)[0].getAttribute('aria-label')).toBe(word);
  });
});

describe('bus cards', () => {
  it.each([[false, '16'], [true, '13']])('compact %s: marks the diverted rows under "Diversion", with no request of their own', async (compact, size) => {
    const { container } = render(card(compact));
    await tick(100);
    expect(lines(container)).toEqual(['Diversion']);
    expect(marks(container)).toHaveLength(2);
    expect(marks(container)[0].getAttribute('width')).toBe(compact ? '13' : size);
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('getSAE'))).toHaveLength(1);
  });

  it('with only diverted lines says "No live buses" too, and the word goes when the feed fails', async () => {
    feed.emt = ONLY_DIVERTED;
    const { container } = render(card(true));
    await tick(100);
    expect(lines(container)).toEqual(['Diversion', 'No live buses']);
    feed.emt = new Error('down');
    await tick(3000);
    expect(lines(container)).toEqual(['Feed is down']);
    expect(marks(container)).toHaveLength(0);
  });
});
