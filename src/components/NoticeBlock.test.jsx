// @vitest-environment jsdom
// The notice block beside Now | Timetable (#523).
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import StationPanel from './StationPanel';
import BusStopBoard from './BusStopBoard';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../services/emtArrivalService', async (orig) => ({ ...(await orig()), fetchStopArrivals: vi.fn(async () => [{ line: '60', destination: 'X', seconds: 300 }]) }));

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const notice = (id, title, lines) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } } });
const strike = notice('strike', 'Huelga: servicio interrumpido', ['5']);
const works = notice('works', 'Desvío por obras', ['3', '5', '9']);
const special = notice('special', 'Horarios especiales del 30 al 31 de diciembre', ['3']);
const night = notice('night', 'Servicio ininterrumpido, desde la noche del 30 de diciembre hasta la mañana del 31 de diciembre', ['3', '5', '9']);
let notices;
let networks; // more than Metro

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
  networks = null;
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async (url) => {
    if (!String(url).includes('service-status')) throw new Error('offline');
    const answer = Object.entries(networks ?? { metrovalencia: notices }).map(([k, list]) => [k, { checkedAt: new Date().toISOString(), notices: list }]);
    return { ok: true, json: async () => ({ networks: Object.fromEntries(answer) }) };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const show = async () => {
  render(<I18nProvider><StationPanel station={station} theme="dark" onClose={() => {}} /></I18nProvider>);
  await loaded();
};
const block = () => document.querySelector('.notice-block');
const word = () => block().querySelector('.notice-line-text').textContent;
const tab = async (name) => { fireEvent.click(screen.getByRole('tab', { name })); await loaded(); };
const lineCount = () => document.querySelectorAll('.notice-line-btn').length;
const dayLine = () => document.querySelector('.notice-line-btn:not(.notice-block)');
const SPECIAL = 'Special timetable · the times here may differ';
// jsdom keeps no scroll position: give the board's body one.
const scroll = (top) => Object.defineProperty(document.querySelector('.station-panel-body'), 'scrollTop', { value: top, writable: true, configurable: true }) && document.querySelector('.station-panel-body');
const pickDay = (i) => {
  fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
  const sheet = screen.getByRole('dialog');
  fireEvent.click(sheet.querySelectorAll('[aria-pressed]')[i]);
  fireEvent.click([...sheet.querySelectorAll('button')].at(-1));
};

describe('the notice block', () => {
  it('stands in the row of the switch with one word, "+n", and stays on both tabs without a second line', async () => {
    notices = [works, strike];
    await show();
    expect(block().closest('.notice-row').querySelector('[role=tablist]')).not.toBeNull();
    expect(word()).toBe('Disruption');
    expect(block().querySelector('.notice-line-more').textContent).toBe('+1');
    expect(block().textContent).toContain('1 more notice');
    expect(lineCount()).toBe(1);
    await tab('Timetable');
    expect(word()).toBe('Disruption');
    expect(lineCount()).toBe(1);
  });

  it('opens the cards under the row, on both tabs, and starts closed after a switch', async () => {
    notices = [works];
    await show();
    fireEvent.click(block());
    expect(block().getAttribute('aria-expanded')).toBe('true');
    const cards = document.querySelector('.notice-line-open');
    expect(cards.closest('.notice-row')).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    await tab('Timetable');
    expect(block().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(block());
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Forward 1 hour' }));
    expect(block().getAttribute('aria-expanded')).toBe('false');
  });

  it.each([
    ['all-night', night, 'All night', 'Runs all night · night times are not in the timetable'],
    ['special', { ...special, lines: ['3', '5', '9'] }, 'Special', 'Special timetable · the times here may differ'],
  ])('keeps what the %s line said in its name and above the cards', async (_, n, short, long) => {
    notices = [n];
    vi.setSystemTime(new Date('2026-12-30T22:30:00Z'));
    await show();
    expect(word()).toBe(short);
    expect(block().textContent).toContain(long);
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said').textContent).toBe(long);
    await tab('Timetable');
    expect(dayLine().querySelector('.notice-line-text').textContent).toBe(long);
  });

  it('names its lines for a screen reader', async () => {
    notices = [strike];
    await show();
    expect(block().querySelector('.visually-hidden .ss-chips').textContent).toBe('5');
  });

  it('names its lines at the top of the opened cards', async () => {
    notices = [strike];
    await show();
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-open > .notice-line-lines').textContent).toBe('5');
  });

  it.each(['Now', 'Timetable'])('brings the opened cards into view on a scrolled %s tab', async (name) => {
    notices = [strike];
    await show();
    if (name !== 'Now') await tab(name);
    const scrolled = scroll(300);
    fireEvent.click(block());
    expect(scrolled.scrollTop).toBe(0);
  });

  it('brings them into view when the day’s line is open already', async () => {
    notices = [strike, special];
    await show();
    await tab('Timetable');
    fireEvent.click(dayLine());
    const scrolled = scroll(300);
    fireEvent.click(block());
    expect(scrolled.scrollTop).toBe(0);
  });

  it('closes its cards for a line filter and for a picked day', async () => {
    notices = [works];
    await show();
    await tab('Timetable');
    fireEvent.click(block());
    fireEvent.click(document.querySelector('[aria-label="Filter by line"] button'));
    expect(block().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(block());
    pickDay(2);
    expect(block().getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the day’s line only for what the block does not say', async () => {
    const soon = { ...works, id: 'soon', start: '2026-12-30T23:00:00Z', end: '2027-01-02T22:00:00Z' };
    notices = [strike, soon];
    await show();
    await tab('Timetable');
    expect(dayLine()).toBeNull(); // today only the strike, which the block says
    pickDay(1);
    expect(dayLine()).not.toBeNull();
  });

  it('keeps the special timetable said under a disruption, once', async () => {
    notices = [strike, special];
    await show();
    await tab('Timetable');
    expect(dayLine().querySelector('.notice-line-text').textContent).toBe(SPECIAL);
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said')).toBeNull();
  });

  it('keeps the warning about the times in the timetable when the block only says "Special"', async () => {
    notices = [special];
    await show();
    await tab('Timetable');
    expect(word()).toBe('Special');
    expect(dayLine().querySelector('.notice-line-text').textContent).toBe(SPECIAL);
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said')).toBeNull(); // not twice
  });

  it('keeps the line of another day whose notice is not the word of the block', async () => {
    notices = [{ ...strike, start: '2026-12-30T06:00:00Z', end: '2026-12-30T21:00:00Z' }, { ...works, start: '2026-12-29T23:00:00Z', end: '2027-01-08T22:00:00Z' }];
    await show();
    await tab('Timetable');
    expect(word()).toBe('Disruption');
    expect(dayLine()).toBeNull(); // today it would say the same
    pickDay(3);
    expect(dayLine().querySelector('.notice-line-text').textContent).toContain('Diversion');
  });


  it('says nothing about the times of a day the special notice does not cover', async () => {
    notices = [special];
    await show();
    await tab('Timetable');
    pickDay(3); // 2 January
    fireEvent.click(block());
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(document.querySelector('.notice-line-said')).toBeNull();
  });
  it('is not there without notices', async () => {
    notices = [];
    await show();
    expect(block()).toBeNull();
    expect(document.querySelector('.notice-row')).toBeNull();
  });
});

describe('the notice block at a bus stop', () => {
  const stop = (code) => <I18nProvider><BusStopBoard stop={{ stopCode: code, name: 'Stop', lines: ['60'] }} onClose={() => {}} /></I18nProvider>;
  const detour = (id, lines) => notice(id, 'Desvío por obras', lines);

  it('closes its cards for another stop, and they stay closed on the way back', async () => {
    networks = { emt: [detour('w', ['60'])] };
    const view = render(stop('20'));
    await loaded();
    fireEvent.click(block());
    view.rerender(stop('1683'));
    await loaded();
    expect(block().getAttribute('aria-expanded')).toBe('false');
    view.rerender(stop('20'));
    await loaded();
    expect(block().getAttribute('aria-expanded')).toBe('false');
  });

  it('names the lines of both networks of a two-network stop', async () => {
    networks = { emt: [detour('w', ['60'])], metrobus: [detour('m', ['161'])] };
    render(<I18nProvider><BusStopBoard stop={{ stopCode: '2164', name: 'Stop', lines: ['60', '62'], metrobusLines: ['161'] }} onClose={() => {}} /></I18nProvider>);
    await loaded();
    fireEvent.click(block());
    expect([...document.querySelectorAll('.notice-line-lines .ss-chips')].map((c) => c.textContent)).toEqual(['60', '161']);
  });
});

describe('the day’s line with two networks', () => {
  it('is kept when the block speaks of the other network', async () => {
    networks = { emt: [notice('w', 'Desvío por obras', ['60'])], metrobus: [notice('m', 'Huelga: servicio interrumpido', ['161'])] };
    render(<I18nProvider><BusStopBoard stop={{ stopCode: '2164', name: 'Stop', lines: ['60'], metrobusLines: ['161'] }} onClose={() => {}} /></I18nProvider>);
    await loaded();
    await tab('Timetable');
    expect(word()).toBe('Disruption');
    expect(dayLine().querySelector('.notice-line-text').textContent).toContain('Diversion');
  });

  it('is not left out for another network’s notice of the same id', async () => {
    const emtSoon = { ...notice('same', 'Desvío por obras', ['60']), start: '2026-12-30T23:00:00Z', end: '2027-01-02T22:00:00Z' };
    networks = { emt: [emtSoon], metrobus: [notice('same', 'Desvío por obras', ['161'])] };
    render(<I18nProvider><BusStopBoard stop={{ stopCode: '2164', name: 'Stop', lines: ['60'], metrobusLines: ['161'] }} onClose={() => {}} /></I18nProvider>);
    await loaded();
    await tab('Timetable');
    pickDay(1);
    expect(dayLine()).not.toBeNull();
  });
});
