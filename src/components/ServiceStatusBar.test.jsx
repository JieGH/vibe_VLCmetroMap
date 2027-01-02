// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import ServiceStatusBar from './ServiceStatusBar';
import { dropBoardStatus, openBoardStatus } from '../services/boardStatus';
import { setFlightBoardOff } from '../services/flightBoardOff';

const cap = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => 'web' } }));

const NOW = Date.parse('2026-12-23T12:00:00Z');
const renfe = (over) => ({
  id: 'r1', kind: null, lines: ['C1', 'C2'], start: '2026-12-22T08:00:00Z', end: null, link: 'https://www.renfe.com/es/es/cercanias/x',
  texts: { es: { title: 'Obras entre Valencia y Sagunt.', body: 'Obras entre Valencia y Sagunt. Hay autobuses.' }, ca: { title: 'Obres entre València i Sagunt.', body: 'Obres entre València i Sagunt. Hi ha autobusos.' } },
  ...over,
});
const answer = (notices, extra = {}) => ({
  networks: {
    metrovalencia: { checkedAt: null, notices: null }, emt: { checkedAt: null, notices: null }, metrobus: { checkedAt: null, notices: null },
    renfe: { checkedAt: new Date(NOW - 60_000).toISOString(), notices }, ...extra,
  },
});

let respond;
let opener; // stands for a board's Status button
const mount = async () => {
  render(<I18nProvider><ServiceStatusBar /></I18nProvider>);
  await act(async () => {});
};
const sheet = () => screen.getByRole('complementary', { name: /^(Service status|Estado del servicio|Estat del servei)$/ });
const isOpen = () => screen.queryByRole('complementary') !== null;
const open = (network = 'renfe') => act(() => openBoardStatus({ id: 'b', opener, network, board: { name: 'Xàtiva', network, notices: [], lines: {} } }));
const tab = (name) => screen.getByRole('tab', { name: new RegExp(`^${name}:`) });
// The level of a network is read from its tab in the panel, so the panel is opened first.
const strip = (name) => { if (!isOpen()) open(); return tab(name); };
const openOn = (name) => { open(); fireEvent.click(tab(name)); };
const at = () => new Date(NOW - 60_000).toISOString();
const allNormal = () => answer([], { metrovalencia: { checkedAt: at(), notices: [] }, emt: { checkedAt: at(), notices: [] }, metrobus: { checkedAt: at(), notices: [] } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(NOW);
  localStorage.clear(); // the last answer is kept there (#573)
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  respond = () => answer([renfe()]);
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => respond() }));
  opener = document.body.appendChild(document.createElement('button'));
});
afterEach(() => { cleanup(); act(() => dropBoardStatus()); opener.remove(); vi.useRealTimers(); });

describe('the tabs', () => {
  it('draws nothing until a board asks', async () => {
    await mount();
    expect(screen.getAllByRole('button')).toEqual([opener]);
    expect(isOpen()).toBe(false);
  });

  it('are named with the networks the server has, with their level and number of notices', async () => {
    await mount();
    expect(strip('Renfe').getAttribute('aria-label')).toBe('Renfe: New changes, 1 notice');
    expect(strip('Metrovalencia').getAttribute('aria-label')).toBe('Metrovalencia: No data');
    expect(screen.getAllByRole('tab')).toHaveLength(4);
  });

  it('a network that is not read yet is No data, never Normal', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('down'); });
    await mount();
    for (const n of ['Metrovalencia', 'EMT', 'MetroBus', 'Renfe']) expect(strip(n).getAttribute('aria-label')).toBe(`${n}: No data`);
  });
});

describe('the panel', () => {
  it('shows on the tapped network its notice: kind, lines, date, then the operator’s text and its official links', async () => {
    await mount();
    openOn('Renfe');
    const panel = sheet();
    expect(within(panel).getByText('Change')).toBeTruthy();
    expect(within(panel).getByText('C1')).toBeTruthy();
    expect(within(panel).getByText(/Since 22 Dec/)).toBeTruthy();
    expect(within(panel).getByText(/Checked at/)).toBeTruthy();
    const hrefs = within(panel).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://www.renfe.com/es/es/cercanias/x', 'https://grupo.renfe.com/es/es/sala-de-prensa/avisos']);
    expect(within(panel).getAllByRole('link').every((a) => a.target === '_blank' && /noopener/.test(a.rel))).toBe(true);
  });

  it('says the hours a notice names beside its dates, also outside them', async () => {
    const body = 'Entre las 17:30 y las 22:00 h, aproximadamente.';
    respond = () => answer([renfe({ texts: { es: { title: body, body } } })]);
    await mount();
    openOn('Renfe');
    expect(within(sheet()).getByText(/22 Dec.* · 17:30–22:00$/)).toBeTruthy();
  });

  it('shows Spanish with a visible tag and lang attribute when the text is not in the user’s language; the title is not said twice', async () => {
    await mount();
    openOn('Renfe');
    const text = screen.getByText(/Obras entre Valencia y Sagunt\./);
    expect(text.closest('[lang]').getAttribute('lang')).toBe('es');
    expect(screen.getByTitle('Text in ES, not translated').textContent).toBe('ES');
    expect(screen.getByText(/Obras entre Valencia y Sagunt\. Hay autobuses\./)).toBeTruthy();
    expect(screen.getAllByText(/Obras entre Valencia y Sagunt\./)).toHaveLength(1);
  });

  it('uses Valencian text without a tag when the app is in Valencian', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ca');
    await mount();
    open();
    expect(screen.getByText(/Obres entre València/).closest('[lang]').getAttribute('lang')).toBe('ca');
    expect(document.querySelector('.ss-langtag')).toBeNull();
    expect(sheet().getAttribute('aria-label')).toBe('Estat del servei');
  });

  it('No data shows its official link and says it is not normal service', async () => {
    await mount();
    openOn('EMT');
    const panel = sheet();
    expect(within(panel).getByText(/not the same as normal service/)).toBeTruthy();
    expect(within(panel).getByRole('link').getAttribute('href')).toBe('https://www.emtvalencia.es/wp/en/breaking-news/');
  });

  it('shows no link that is not https on an operator’s own host', async () => {
    respond = () => answer([renfe({ link: 'http://www.renfe.com/x' }), renfe({ id: 'r2', link: 'https://evil.example/renfe.com' })]);
    await mount();
    openOn('Renfe');
    expect(within(sheet()).getAllByRole('link')).toHaveLength(1); // the official page only
  });

  it('closes with Escape and the close button after its animation, and gives the focus back to the board’s button', async () => {
    await mount();
    for (const close of [
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
    ]) {
      opener.focus();
      open();
      expect(document.activeElement).toBe(tab('Renfe')); // keyboard and screen reader users land in the sheet
      close();
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(opener);
    }
  });

  it('a swipe down on the sheet closes it, also when it is expanded (it opens expanded)', async () => {
    await mount();
    open();
    const handle = sheet(); // the handle in portrait, the whole card in landscape
    fireEvent.pointerDown(handle, { clientY: 200, pointerId: 1, isPrimary: true, button: 0 });
    fireEvent.pointerMove(handle, { clientY: 300, pointerId: 1, isPrimary: true });
    fireEvent.pointerUp(handle, { clientY: 300, pointerId: 1, isPrimary: true });
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(isOpen()).toBe(false);
  });

  it('the tabs are one tab stop and move with the arrow keys', async () => {
    await mount();
    openOn('Metrovalencia');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((x) => x.tabIndex)).toEqual([0, -1, -1, -1]);
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(screen.getAllByRole('tab')[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getAllByRole('tab')[1]);
    fireEvent.keyDown(document.activeElement, { key: 'End' });
    expect(screen.getAllByRole('tab')[3].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' });
    expect(screen.getAllByRole('tab')[0].getAttribute('aria-selected')).toBe('true');
  });

  it('folds information and back-to-normal notices under one row', async () => {
    respond = () => answer([renfe({ kind: 'info', id: 'i' }), renfe({ id: 'ok', texts: { es: { title: 'Servicio restablecido', body: 'Servicio restablecido' } } })]);
    await mount();
    expect(strip('Renfe').getAttribute('aria-label')).toBe('Renfe: Normal service');
    fireEvent.click(strip('Renfe'));
    fireEvent.click(screen.getByRole('button', { name: /2 information notices/ }));
    expect(screen.getByText('Resolved')).toBeTruthy();
  });
});

describe('the airport tab', () => {
  const airport = (notices, extra) => ({ checkedAt: at(), notices, ...extra });
  const note = (over) => ({ id: 'a1', kind: 'info', lines: [], start: null, end: null, link: 'https://www.aena.es/es/infovuelos.html',
    texts: { es: { title: 'Cancelados o desviados: 3 de los 31 vuelos del panel de hoy', body: '' }, en: { title: 'Cancelled or diverted: 3 of the 31 flights on today’s board', body: '' } }, ...over });
  const five = (a) => () => answer([], { ...allNormal().networks, renfe: { checkedAt: at(), notices: [] }, airport: a });

  it('is the fifth tab when the answer has the network, with its mark, name and official page', async () => {
    respond = five(airport([]));
    await mount();
    open();
    expect(screen.getAllByRole('tab').map((x) => x.id)).toEqual(['metrovalencia', 'emt', 'metrobus', 'renfe', 'airport'].map((n) => `ss-tab-${n}`));
    expect(tab('Airport').getAttribute('aria-label')).toBe('Airport: Normal service');
    fireEvent.click(tab('Airport'));
    expect(within(sheet()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://www.aena.es/en/valencia.html']);
  });

  it('shows the airport’s disruption on its tab', async () => {
    respond = five(airport([note({ kind: 'disruption' })]));
    await mount();
    openOn('Airport');
    expect(within(sheet()).getByText(/Cancelled or diverted: 3 of the 31/)).toBeTruthy();
  });

  it('with a partial answer shows what was read, says a part is missing, and is never Normal', async () => {
    respond = five(airport([note()], { partial: true }));
    await mount();
    openOn('Airport');
    expect(tab('Airport').getAttribute('aria-label')).toBe('Airport: No data');
    expect(within(sheet()).getByText('Part of this network’s notices could not be checked.')).toBeTruthy();
    expect(within(sheet()).queryByText(/does not mean/)).toBeNull();
    fireEvent.click(within(sheet()).getByRole('button', { name: /1 information notice/ }));
    expect(within(sheet()).getByText(/Cancelled or diverted: 3 of the 31/)).toBeTruthy();
  });

  it('is hidden as soon as "off" is heard from the Flight Board', async () => {
    respond = five(airport([]));
    await mount();
    openOn('Airport');
    act(() => setFlightBoardOff(true));
    expect(screen.queryByRole('tab', { name: /^Airport/ })).toBeNull();
    act(() => setFlightBoardOff(false));
  });

  it('is hidden when the server answered without it, and a sheet asked for the airport shows the first tab', async () => {
    respond = () => answer([], { ...allNormal().networks, renfe: { checkedAt: at(), notices: [] } });
    await mount();
    open('airport');
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.queryByRole('tab', { name: /^Airport/ })).toBeNull();
    expect(tab('Metrovalencia').getAttribute('aria-selected')).toBe('true');
  });

  it('shows all five tabs as No data before the first answer', async () => {
    globalThis.fetch = vi.fn(() => new Promise(() => {}));
    await mount();
    open();
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    expect(tab('Airport').getAttribute('aria-label')).toBe('Airport: No data');
  });

  it('keyboard moves over the visible tabs only, and the open airport tab going away does not crash the sheet', async () => {
    respond = five(airport([]));
    await mount();
    openOn('Airport');
    fireEvent.keyDown(document.activeElement ?? tab('Airport'), { key: 'ArrowRight' });
    expect(tab('Metrovalencia').getAttribute('aria-selected')).toBe('true'); // from the last of five to the first
    fireEvent.click(tab('Airport'));
    respond = () => answer([], { ...allNormal().networks, renfe: { checkedAt: at(), notices: [] } }); // the switch is turned on while the airport tab is open
    await act(async () => { vi.advanceTimersByTime(5 * 60 * 1000 + 1); });
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(tab('Metrovalencia').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Metrovalencia'), { key: 'End' });
    expect(tab('Renfe').getAttribute('aria-selected')).toBe('true');
  });
});

describe('the panel as a sheet', () => {
  it('is a named sheet like the other boards, not a modal dialog, with no backdrop', async () => {
    await mount();
    open();
    expect(sheet().hasAttribute('aria-modal')).toBe(false);
    expect(sheet().classList.contains('status-sheet')).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.ss-backdrop')).toBeNull();
  });

  it('a notice without any text still shows kind, lines, date and link, and no empty text', async () => {
    respond = () => answer([renfe({ texts: {} })]);
    await mount();
    openOn('Renfe');
    const card = sheet().querySelector('.ss-notice');
    expect(within(card.closest('section')).getByText('Change')).toBeTruthy();
    expect(within(card).getByText('C1')).toBeTruthy();
    expect(within(card).getByText(/Since 22 Dec/)).toBeTruthy();
    expect(within(card).getByRole('link')).toBeTruthy();
    expect(card.querySelector('.ss-text')).toBeNull();
  });
});

describe('asking the server', () => {
  it('asks once on opening and every 5 minutes while visible, and not while hidden', async () => {
    await mount();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/service-status');
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(fetch).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    await act(async () => { vi.advanceTimersByTime(15 * 60_000); });
    expect(fetch).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('coming back (focus and visibilitychange together) asks once', async () => {
    await mount();
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a request that hangs is given up after 10 seconds, also without AbortSignal.timeout, so the next poll still happens', async () => {
    const timeout = AbortSignal.timeout;
    delete AbortSignal.timeout;
    try {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(NOW);
      globalThis.fetch = vi.fn((_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))));
      await mount();
      await act(async () => { vi.advanceTimersByTime(10_000); });
      await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally { AbortSignal.timeout = timeout; }
  });

  it('keeps the last answer while its own check is under an hour old, then shows No data', async () => {
    await mount();
    expect(strip('Renfe').getAttribute('aria-label')).toMatch(/New changes/);
    globalThis.fetch = vi.fn(async () => { throw new Error('down'); });
    vi.setSystemTime(NOW + 30 * 60_000);
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(strip('Renfe').getAttribute('aria-label')).toMatch(/New changes/);
    vi.setSystemTime(NOW + 61 * 60_000 + 60_000);
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(strip('Renfe').getAttribute('aria-label')).toBe('Renfe: No data');
  });
});

describe('MetroBus notices from Met Go (#296)', () => {
  const metgo = (title, link) => ({ id: title, kind: null, lines: [], start: null, end: null, texts: { es: { title, body: '' } }, link });
  const open = async (language, updatedAt = '2026-12-22') => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    respond = () => answer([], { metrobus: { checkedAt: new Date(NOW - 60_000).toISOString(), updatedAt, notices: [
      metgo('Desvíos por obras en Pobla de Farnals', 'https://metgovalencia.com/wp-content/uploads/a.pdf'),
      metgo('Aviso sin enlace', null),
    ] } });
    await mount();
    openOn('MetroBus');
    return sheet();
  };

  it.each([
    ['en', 'Read it at the operator (PDF)', 'Operator’s last update: 22 Dec'],
    ['es', 'Leerlo en el operador (PDF)', 'Última actualización del operador: 22 dic'],
    ['ca', 'Llig-ho a l’operador (PDF)', 'Última actualització de l’operador: 22 de des.'],
  ])('names a PDF link as such, and shows the operator’s last update, in %s', async (language, pdf, updated) => {
    const panel = await open(language);
    expect(within(panel).getByRole('link', { name: pdf }).getAttribute('href')).toBe('https://metgovalencia.com/wp-content/uploads/a.pdf');
    expect(within(panel).getByText(updated)).toBeTruthy();
  });

  it('shows no date on a notice without one, and no update line when the operator gave none', async () => {
    const panel = await open('en', null);
    expect(within(panel).queryByText(/Since|Until|From/)).toBeNull();
    expect(within(panel).queryByText(/last update/)).toBeNull();
    expect(within(panel).getAllByRole('link')).toHaveLength(2); // the official page and the one PDF
  });
});

describe('the link of a notice in the language shown (#295)', () => {
  it('prefers the link of the text it shows, else the notice link', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ca');
    const n = (id, texts) => ({ id, kind: 'incident', lines: [], start: '2026-12-01T00:00:00Z', end: null, link: 'https://www.emtvalencia.es/wp/es/', texts });
    respond = () => answer([], { emt: { checkedAt: new Date(NOW - 60_000).toISOString(), notices: [
      n('a', { es: { title: 'Uno', link: 'https://www.emtvalencia.es/wp/es/' }, ca: { title: 'Un', link: 'https://www.emtvalencia.es/wp/ca/' } }),
      n('b', { ca: { title: 'Dos' } }),
    ] } });
    await mount();
    openOn('EMT');
    const hrefs = within(sheet()).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.slice(0, -1)).toEqual(['https://www.emtvalencia.es/wp/ca/', 'https://www.emtvalencia.es/wp/es/']);
  });
});

describe('a notice for many lines (#295)', () => {
  const emtNotice = (lines) => ({ id: 'e1', kind: 'incident', lines, start: '2026-12-01T00:00:00Z', end: null, link: null, texts: { es: { title: 'Desvío.', body: '' } } });
  const open = async (lines) => {
    respond = () => answer([], { emt: { checkedAt: new Date(NOW - 60_000).toISOString(), notices: [emtNotice(lines)] } });
    await mount();
    openOn('EMT');
    return sheet();
  };

  it('shows the first six lines and "+N", which a screen reader reads with all the lines it stands for', async () => {
    const panel = await open(['4', '6', '7', '9', '12', '13', '14', '16', 'C1']);
    expect(panel.querySelectorAll('.ss-chips .bus-badge, .ss-chips > span:not(.ss-more)')).toHaveLength(6);
    const more = within(panel).getByText('+3');
    expect(more.getAttribute('aria-label')).toBe('3 more lines: 14, 16, C1');
  });

  it('shows all of six lines and no "+N"', async () => {
    const panel = await open(['4', '6', '7', '9', '12', '13']);
    expect(panel.querySelector('.ss-more')).toBeNull();
  });
});

describe('the ordered sheet (#570)', () => {
  const lift = (i, over) => renfe({ id: `a${i}`, kind: 'access', lines: [], start: '2026-12-01T00:00:00Z', texts: { es: { title: `Ascensor ${i}.`, body: '' } }, ...over });
  const headings = () => [...sheet().querySelectorAll('.ss-kind')].map((h) => h.textContent); // word, number to see, number to hear
  const rows = () => sheet().querySelectorAll('article');
  const withBoard = (notices) => act(() => openBoardStatus({ id: 'b', opener, network: 'renfe', board: { name: 'Xàtiva', network: 'renfe', notices, lines: { renfe: [] } } }));

  it('groups notices by their word, each word said once, with the number when more than one', async () => {
    respond = () => answer([lift(1), renfe(), lift(2)]);
    await mount();
    openOn('Renfe');
    expect(headings()).toEqual(['Change', 'Accessibility2 2 notices']); // the order of the first notice of each group
    expect([...rows()].map((r) => r.closest('section').querySelector('.ss-kind').textContent)).toEqual(['Change', 'Accessibility2 2 notices', 'Accessibility2 2 notices']);
    expect(sheet().querySelector('.ss-count').getAttribute('aria-hidden')).toBe('true'); // a bare number is not said
    expect(rows()[0].textContent).not.toContain('Change');
  });

  it('shows four of a group, and of more the first three with a button for the rest', async () => {
    respond = () => answer([1, 2, 3, 4].map((i) => lift(i)));
    await mount();
    openOn('Renfe');
    expect(rows()).toHaveLength(4);
    cleanup();
    act(() => dropBoardStatus());
    respond = () => answer([1, 2, 3, 4, 5].map((i) => lift(i)));
    await mount();
    openOn('Renfe');
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '2 more notices' }));
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /more notices/ })).toBeNull();
    expect(document.activeElement).toBe(rows()[3]); // the first newly shown, not the body
    expect(rows()[3].tabIndex).toBe(-1);
  });

  it('never shortens disruptions or the board’s own notices', async () => {
    const strikes = [1, 2, 3, 4, 5].map((i) => lift(i, { id: `d${i}`, kind: 'disruption' }));
    respond = () => answer(strikes);
    await mount();
    openOn('Renfe');
    expect(rows()).toHaveLength(5);
    cleanup();
    act(() => dropBoardStatus());
    respond = () => answer([]);
    await mount();
    withBoard([1, 2, 3, 4, 5].map((i) => lift(i, { group: 'older' })));
    expect(rows()).toHaveLength(5);
  });

  it('says when it was checked under the title, and the operator notes are the last lines of the list, with no fixed foot', async () => {
    await mount();
    openOn('Renfe');
    expect(within(sheet().querySelector('.station-panel-header')).getByText(/Checked at/)).toBeTruthy();
    expect(sheet().querySelector('.ss-panel').lastElementChild.textContent).toContain('operator’s own');
    expect(sheet().querySelector('.ss-panel-foot')).toBeNull();
    fireEvent.click(tab('EMT'));
    expect(within(sheet()).queryByText(/Checked at/)).toBeNull();
  });

  it('names only the selected tab, with its short name', async () => {
    await mount();
    openOn('Metrovalencia');
    expect(screen.getAllByRole('tab').map((x) => x.querySelector('.ss-tab-name')?.textContent ?? '')).toEqual(['Metro', '', '', '']);
    fireEvent.click(tab('Renfe'));
    expect(screen.getAllByRole('tab').map((x) => x.querySelector('.ss-tab-name')?.textContent ?? '')).toEqual(['', '', '', 'Renfe']);
  });

  it('marks the date of a notice that has not started', async () => {
    respond = () => answer([renfe(), renfe({ id: 'later', start: '2027-01-05T08:00:00Z', texts: { es: { title: 'Obras luego.', body: '' } } })]);
    await mount();
    openOn('Renfe');
    const dates = [...sheet().querySelectorAll('.ss-date')];
    expect(dates.map((d) => d.classList.contains('ss-soon'))).toEqual([false, true]);
    expect(dates[1].textContent).toMatch(/^From 5 Jan/);
  });

  it('a started notice outside its hours keeps its dates, quiet', async () => {
    await mount();
    withBoard([renfe({ kind: 'change', group: 'soon' })]);
    const date = sheet().querySelector('.ss-date');
    expect(date.textContent).toMatch(/^Since 22 Dec/);
    expect(date.classList.contains('ss-soon')).toBe(false);
  });

  it('links a notice by an icon named like before, with "PDF" to see for a PDF', async () => {
    respond = () => answer([renfe({ link: 'https://www.renfe.com/a.pdf' })]);
    await mount();
    openOn('Renfe');
    expect(within(sheet()).getByRole('link', { name: 'Read it at the operator (PDF)' }).textContent).toBe('PDF');
  });
});

describe('the EMT tab when our server does not answer', () => {
  afterEach(() => { cap.native = false; });
  const pages = () => fetch.mock.calls.filter(([url]) => String(url).includes('www.emtvalencia.es'));
  const settle = async () => { await act(async () => {}); await act(() => vi.dynamicImportSettled()); await act(async () => {}); };

  it('asks EMT only once the tab is on screen', async () => {
    cap.native = true;
    globalThis.fetch = vi.fn(async () => { throw new Error('down'); });
    await mount();
    open();
    await settle();
    expect(pages()).toEqual([]);
    fireEvent.click(tab('EMT'));
    await settle();
    expect(pages()).toHaveLength(1);
  });
});
