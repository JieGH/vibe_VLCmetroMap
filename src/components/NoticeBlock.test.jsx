// @vitest-environment jsdom
// The notice block beside Now | Timetable (#523).
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import StationPanel from './StationPanel';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const notice = (id, title, lines) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } } });
const strike = notice('strike', 'Huelga: servicio interrumpido', ['5']);
const works = notice('works', 'Desvío por obras', ['3', '5', '9']);
const special = notice('special', 'Horarios especiales del 30 al 31 de diciembre', ['3']);
const night = notice('night', 'Servicio ininterrumpido, desde la noche del 30 de diciembre hasta la mañana del 31 de diciembre', ['3', '5', '9']);
let notices;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async (url) => {
    if (!String(url).includes('service-status')) throw new Error('offline');
    return { ok: true, json: async () => ({ networks: { metrovalencia: { checkedAt: new Date().toISOString(), notices } } }) };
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
  });

  it('names its lines for a screen reader', async () => {
    notices = [strike];
    await show();
    expect(block().querySelector('.visually-hidden .ss-chips').textContent).toBe('5');
  });

  it('keeps the day’s line for a notice the block does not show', async () => {
    notices = [{ ...works, start: '2026-12-30T22:00:00Z', end: '2027-01-02T22:00:00Z' }];
    await show();
    expect(block()).toBeNull();
    expect(document.querySelector('.notice-row')).toBeNull();
    await tab('Timetable');
    fireEvent.click(screen.getByRole('button', { name: 'Forward 1 hour' }));
    for (let i = 0; i < 12; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Forward 1 hour' }));
    expect(document.querySelector('.notice-line-btn:not(.notice-block)')).not.toBeNull();
  });

  it('is not there without notices', async () => {
    notices = [];
    await show();
    expect(block()).toBeNull();
    expect(document.querySelector('.notice-row')).toBeNull();
  });
});
