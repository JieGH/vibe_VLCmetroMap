// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import ServiceStatusBar from './ServiceStatusBar';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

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
const mount = async (props = {}) => {
  render(<I18nProvider><ServiceStatusBar isSearchOpen={false} onToggleSearch={() => {}} {...props} /></I18nProvider>);
  await act(async () => {});
};
const strip = (name) => screen.getByRole('button', { name: new RegExp(`^${name}:`) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  respond = () => answer([renfe()]);
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => respond() }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the strip', () => {
  it('shows four marks, each named with network, level and number of notices', async () => {
    await mount();
    expect(strip('Renfe').getAttribute('aria-label')).toBe('Renfe: New changes, 1 notice');
    expect(strip('Metrovalencia').getAttribute('aria-label')).toBe('Metrovalencia: No data');
    expect(screen.getAllByRole('button', { name: /^(Metrovalencia|EMT|MetroBus|Renfe):/ })).toHaveLength(4);
  });

  it('a network that is not read yet is No data, never Normal', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('down'); });
    await mount();
    for (const n of ['Metrovalencia', 'EMT', 'MetroBus', 'Renfe']) expect(strip(n).getAttribute('aria-label')).toBe(`${n}: No data`);
  });

  it('the search button keeps the old button’s name and opens the same search', async () => {
    const toggle = vi.fn();
    await mount({ onToggleSearch: toggle });
    fireEvent.click(screen.getByRole('button', { name: 'Where are you going?' }));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('feedback-chip')).toBeNull();
  });
});

describe('the panel', () => {
  it('opens on the tapped network with its notice: kind, lines, date, then the operator’s text and its official links', async () => {
    await mount();
    fireEvent.click(strip('Renfe'));
    const panel = screen.getByRole('dialog');
    expect(within(panel).getByText('Change')).toBeTruthy();
    expect(within(panel).getByText('C1')).toBeTruthy();
    expect(within(panel).getByText(/Since 22 Dec/)).toBeTruthy();
    expect(within(panel).getByText(/Checked at/)).toBeTruthy();
    const hrefs = within(panel).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://www.renfe.com/es/en/cercanias/cercanias-valencia', 'https://www.renfe.com/es/es/cercanias/x']);
    expect(within(panel).getAllByRole('link').every((a) => a.target === '_blank' && /noopener/.test(a.rel))).toBe(true);
  });

  it('shows Spanish with a visible tag and lang attribute when the text is not in the user’s language; the title is not said twice', async () => {
    await mount();
    fireEvent.click(strip('Renfe'));
    const text = screen.getByText(/Obras entre Valencia y Sagunt\./);
    expect(text.closest('[lang]').getAttribute('lang')).toBe('es');
    expect(screen.getByTitle('Text in ES, not translated').textContent).toBe('ES');
    expect(screen.queryByText(/Hay autobuses/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Obras entre Valencia/ }));
    expect(screen.getByText(/Obras entre Valencia y Sagunt\. Hay autobuses\./)).toBeTruthy();
    expect(screen.getAllByText(/Obras entre Valencia y Sagunt\./)).toHaveLength(1);
  });

  it('uses Valencian text without a tag when the app is in Valencian', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ca');
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /^Renfe:/ }));
    expect(screen.getByText(/Obres entre València/).closest('[lang]').getAttribute('lang')).toBe('ca');
    expect(document.querySelector('.ss-langtag')).toBeNull();
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Estat del servici');
  });

  it('No data shows its official link and says it is not normal service', async () => {
    await mount();
    fireEvent.click(strip('EMT'));
    const panel = screen.getByRole('dialog');
    expect(within(panel).getByText(/not the same as normal service/)).toBeTruthy();
    expect(within(panel).getByRole('link').getAttribute('href')).toBe('https://www.emtvalencia.es/wp/en/breaking-news/');
  });

  it('shows no link that is not https on an operator’s own host', async () => {
    respond = () => answer([renfe({ link: 'http://www.renfe.com/x' }), renfe({ id: 'r2', link: 'https://evil.example/renfe.com' })]);
    await mount();
    fireEvent.click(strip('Renfe'));
    expect(within(screen.getByRole('dialog')).getAllByRole('link')).toHaveLength(1); // the official page only
  });

  it('closes with Escape, the close button and a tap outside, and gives the focus back to the mark', async () => {
    await mount();
    for (const close of [
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
      () => fireEvent.pointerDown(document.querySelector('.ss-backdrop')),
    ]) {
      const mark = strip('Renfe');
      mark.focus();
      fireEvent.click(mark);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
      close();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(strip('Renfe'));
    }
  });

  it('the tabs are one tab stop and move with the arrow keys', async () => {
    await mount();
    fireEvent.click(strip('Metrovalencia'));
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
