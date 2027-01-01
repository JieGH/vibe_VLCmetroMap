// @vitest-environment jsdom
// The notice words of the Board Status Button beside Now | Timetable (#523, #552), and the notices its sheet shows.
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import StationPanel from './StationPanel';
import BusStopBoard from './BusStopBoard';
import ServiceStatusBar from './ServiceStatusBar';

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
const app = (node) => <I18nProvider><ServiceStatusBar open={null} setOpen={() => {}} />{node}</I18nProvider>; // the bar draws the sheet
const show = async () => {
  render(app(<StationPanel station={station} theme="dark" onClose={() => {}} />));
  await loaded();
};
const block = () => document.querySelector('.notice-block');
const word = () => block().querySelector('.notice-line-text').textContent;
const tab = async (name) => { fireEvent.click(screen.getByRole('tab', { name })); await loaded(); };
const lineCount = () => document.querySelectorAll('.notice-line-btn').length;
const section = () => document.querySelector('.ss-board');
const sectionCards = () => [...section().querySelectorAll('article')];
const sheetTab = async (name) => { fireEvent.click(document.querySelector(`[id=ss-tab-${name}]`)); await loaded(); };
const inRow = () => Boolean(document.querySelector('.notice-row [role=tablist]'));
const pickDay = (i) => {
  fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
  const sheet = screen.getByRole('dialog');
  fireEvent.click(sheet.querySelectorAll('[aria-pressed]')[i]);
  fireEvent.click([...sheet.querySelectorAll('button')].at(-1));
};

describe('the button of a board with notices', () => {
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

  it.each([
    ['all-night', night, 'All night', 'Runs all night · night times are not in the timetable'],
    ['special', { ...special, lines: ['3', '5', '9'] }, 'Special', 'Special timetable · the times here may differ'],
  ])('keeps what the %s line said in its name and above the cards of the sheet', async (_, n, short, long) => {
    notices = [n];
    vi.setSystemTime(new Date('2026-12-30T22:30:00Z'));
    await show();
    expect(word()).toBe(short);
    expect(block().textContent).toContain(long);
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said').textContent).toBe(long);
    await tab('Timetable');
    expect([lineCount(), word()]).toEqual([1, short]);
    expect(block().textContent).toContain(long);
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said').textContent).toBe(long);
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

  const today = { ...strike, start: '2026-12-30T06:00:00Z', end: '2026-12-30T21:00:00Z' };
  const january = { ...works, start: '2026-12-31T23:00:00Z', end: '2027-01-08T22:00:00Z' };

  it.each([
    ['disruption', strike, 'Disruption'], ['diversion', works, 'Diversion'], ['special', special, 'Special'],
    ['all-night', night, 'All night'],
  ])('is the only notice button of the Timetable for a %s', async (_, n, short) => {
    notices = [n];
    await show();
    await tab('Timetable');
    if (n === night) pickDay(0);
    expect([lineCount(), word()]).toEqual([1, short]);
  });

  it('speaks of the picked day, and says Status on a day without notices', async () => {
    notices = [today, january];
    await show();
    await tab('Timetable');
    expect([lineCount(), word(), block().querySelector('.notice-line-more')]).toEqual([1, 'Disruption', null]);
    pickDay(1); // 31 December: nothing
    expect([lineCount(), word(), inRow()]).toEqual([1, 'Status', true]);
    pickDay(3); // 2 January
    expect([lineCount(), word()]).toEqual([1, 'Diversion']);
    fireEvent.click(block());
    expect(sectionCards()).toHaveLength(1);
    expect(sectionCards()[0].textContent).toContain('Desvío por obras');
  });

  it('says nothing about the times of a day the special notice does not cover', async () => {
    notices = [special, january];
    await show();
    await tab('Timetable');
    pickDay(3);
    expect(word()).toBe('Diversion');
    fireEvent.click(block());
    expect(sectionCards()).toHaveLength(1);
    expect(document.querySelector('.notice-line-said')).toBeNull();
  });

});

describe('the button and sheet at a bus stop', () => {
  const stop = (code) => app(<BusStopBoard stop={{ stopCode: code, name: 'Stop', lines: ['60'] }} onClose={() => {}} />);
  const detour = (id, lines) => notice(id, 'Desvío por obras', lines);

  it('closes the sheet for another stop, and it stays closed on the way back', async () => {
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

  it('reads without a stray space when it has a longer form but names no lines', async () => {
    notices = [{ ...special, lines: ['3', '5', '9'] }];
    await show();
    expect(block().textContent).toContain('may differ, Metrovalencia');
  });

  it('reads without a stray space when the word has no longer form', async () => {
    networks = { emt: [detour('w', ['60'])] };
    render(stop('20'));
    await loaded();
    expect(block().textContent).toContain('Diversion, EMT:');
  });

  it('names the lines of each network of a two-network stop under its tab', async () => {
    networks = { emt: [detour('w', ['60'])], metrobus: [detour('m', ['161'])] };
    render(app(<BusStopBoard stop={{ stopCode: '2164', name: 'Stop', lines: ['60', '62'], metrobusLines: ['161', '170'] }} onClose={() => {}} />));
    await loaded();
    expect(block().querySelector('.visually-hidden .ss-chips').textContent).toBe('60');
    fireEvent.click(block());
    expect(section().querySelector('.notice-line-lines').textContent).toBe('60');
    await sheetTab('metrobus');
    expect(section().querySelector('.notice-line-lines').textContent).toBe('161');
  });
});

describe('the Timetable button with two networks', () => {
  const board = (stop) => app(<BusStopBoard stop={{ name: 'Stop', ...stop }} onClose={() => {}} />);
  const two = { stopCode: '2164', lines: ['60'], metrobusLines: ['161'] };

  it('is one button, most serious first, with the notices and lines of both', async () => {
    networks = { emt: [notice('same', 'Desvío por obras', ['60'])], metrobus: [notice('m', 'Huelga: servicio interrumpido', ['161'])] };
    render(board(two));
    await loaded();
    await tab('Timetable');
    expect([lineCount(), word(), block().querySelector('.notice-line-more').textContent]).toEqual([1, 'Disruption', '+1']);
    fireEvent.click(block());
    expect(sectionCards()).toHaveLength(1);
    expect(sectionCards()[0].textContent).toContain('Huelga');
    await sheetTab('emt');
    expect(sectionCards()[0].textContent).toContain('Desvío');
  });

  it('covers a MetroBus-only stop', async () => {
    networks = { metrobus: [notice('m', 'Desvío por obras', ['161'])] };
    render(board({ stopCode: '4053', network: 'metrobus', lines: ['161'] }));
    await loaded();
    await tab('Timetable');
    expect([lineCount(), word()]).toEqual([1, 'Diversion']);
  });
});

describe('the Now tab counts the whole day, as the Timetable does (#525)', () => {
  const at = (id, title, lines) => ({ ...notice(id, title, lines), start: '2026-12-29T23:00:00.000Z', end: '2026-12-30T22:59:59.999Z' });
  const later = (lines) => at('later', 'Desvío por obras. Entre las 14:00 y las 20:00 h.', lines); // it is 12:00
  const signs = () => document.querySelectorAll('[class*=line-mark]').length;
  const bus = async (stop) => { render(app(<BusStopBoard stop={{ name: 'Stop', ...stop }} onClose={() => {}} />)); await loaded(); };
  const sameOnBothTabs = async (said) => {
    expect([word(), lineCount(), inRow()]).toEqual([said, 1, true]);
    await tab('Timetable');
    expect([word(), lineCount(), inRow()]).toEqual([said, 1, true]);
  };

  it('at a Metro station, without a sign on the badges yet', async () => {
    notices = [later(['3'])];
    await show();
    expect(signs()).toBe(0);
    await sameOnBothTabs('Diversion');
  });

  it('at an EMT stop, and at a MetroBus one', async () => {
    networks = { emt: [later(['60'])], metrobus: [later(['161'])] };
    await bus({ stopCode: '20', lines: ['60'] });
    expect(signs()).toBe(0);
    await sameOnBothTabs('Diversion');
    cleanup();
    await bus({ stopCode: '4053', network: 'metrobus', lines: ['161'] });
    await sameOnBothTabs('Diversion');
  });

  it('at a bus stop whose only notice is a special timetable', async () => {
    networks = { emt: [notice('s', 'Horarios especiales del 30 al 31 de diciembre', ['60'])] };
    await bus({ stopCode: '20', lines: ['60'] });
    await sameOnBothTabs('Special');
  });

  it('but not when its hours are over, or it is for tomorrow', async () => {
    notices = [at('gone', 'Desvío por obras. Entre las 8:00 y las 10:00 h.', ['3']), { ...later(['3']), id: 'next', start: '2026-12-30T23:00:00.000Z', end: '2026-12-31T22:59:59.999Z' }];
    await show();
    expect(word()).toBe('Status');
  });

  it('after midnight still counts the Service Day that runs', async () => {
    vi.setSystemTime(new Date('2026-12-30T23:30:00Z')); // 00:30 on the 31st in Madrid
    notices = [notice('s', 'Horarios especiales el 30 de diciembre', ['3'])];
    await show();
    expect(word()).toBe('Special');
  });

  it('keeps an all-night service the morning after, which is no notice of that day', async () => {
    vi.setSystemTime(new Date('2026-12-31T03:30:00Z')); // 04:30 in Madrid: the next Service Day, before the first train
    notices = [notice('n', 'Servicio ininterrumpido, desde la noche del 30 de diciembre hasta la mañana del 31 de diciembre', ['3', '5', '9'])];
    await show();
    expect(word()).toBe('All night');
  });
});

describe('the special timetable of every MetroBus line, which has no days (#526)', () => {
  const christmas = { ...notice('nav', 'Horarios de Navidad', ['161', '170']), special: true };
  const board = async (stop) => { render(app(<BusStopBoard stop={{ name: 'Stop', ...stop }} onClose={() => {}} />)); await loaded(); };

  it('is on both tabs of a MetroBus stop, says that the times may differ, and is gone on another day', async () => {
    networks = { metrobus: [christmas] };
    await board({ stopCode: '4053', network: 'metrobus', lines: ['161'] });
    expect(word()).toBe('Special');
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said').textContent).toMatch(/^Special timetable .* may differ$/);
    expect(document.querySelector('.notice-line-open .ss-chips')).toBeNull(); // not the 102 lines
    await tab('Timetable');
    expect([word(), lineCount()]).toEqual(['Special', 1]);
    pickDay(1);
    expect(word()).toBe('Status');
  });

  it('is at a stop of both networks, and not at an EMT stop', async () => {
    networks = { emt: [], metrobus: [christmas] };
    await board({ stopCode: '2164', lines: ['60'], metrobusLines: ['161'] });
    expect(word()).toBe('Special');
    fireEvent.click(block());
    expect(document.querySelector('.notice-line-said').textContent).toMatch(/^Special timetable .* may differ$/); // under the MetroBus tab
    cleanup();
    await board({ stopCode: '20', lines: ['161'] });
    expect(word()).toBe('Status');
  });
});
