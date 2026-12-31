// @vitest-environment jsdom
// The one row of a station's timetable (#524): first trains, now, last trains, calendar with the day shown.
import React from 'react';
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import StationTimetable from './StationTimetable';
import RenfeStationBoard from './RenfeStationBoard';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2027-01-01T11:00:00Z')); // Friday 1 January, 12:00 in Madrid
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  globalThis.fetch = vi.fn(async () => { throw new Error('offline'); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const show = async (node) => { render(<I18nProvider>{node}</I18nProvider>); await loaded(); };
const scrolled = (node) => <div style={{ overflowY: 'auto' }}>{node}</div>;
const metro = () => scrolled(<StationTimetable stationProps={{ name: 'Xàtiva' }} lineIds={['3', '5', '9']} now={Date.now()} pill={null} />);
const bus = () => scrolled(<StationTimetable kind="bus" stopId="20" lineIds={['19']} now={Date.now()} pill={null} />);
const row = () => screen.getByRole('group', { name: 'Departure time' });
const buttons = (group = row()) => within(group).getAllByRole('button');
const names = (group) => buttons(group).map((b) => b.getAttribute('aria-label'));
const clock = (group = row()) => buttons(group)[1];
const calendar = () => buttons()[3];
const pickTomorrow = () => {
  fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(dialog.querySelectorAll('button[aria-pressed]')[1]);
  fireEvent.click([...dialog.querySelectorAll('button')].at(-1));
};

describe.each([
  ['Metro', metro, 'trains'],
  ['bus', bus, 'buses'],
])('the row of a %s board', (_, board, many) => {
  it('has four buttons with their names, the day as the only text, and no hour steps', async () => {
    await show(board());
    expect(names()).toEqual([`First ${many}`, 'Now', `Last ${many}`, 'Fri 1, Choose day and time']);
    expect(buttons().map((b) => b.textContent)).toEqual(['', '', '', 'Fri 1']);
    expect(screen.queryByRole('button', { name: /1 hour/ })).toBeNull();
    expect(row().textContent).not.toMatch(/:|Now|Today/);
  });

  it('shows the picked day, and the clock goes back to today', async () => {
    await show(board());
    expect(clock().getAttribute('aria-pressed')).toBe('true');
    pickTomorrow();
    expect(calendar().textContent).toBe('Sat 2');
    expect(clock().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(buttons()[0]);
    expect(calendar().textContent).toBe('Sat 2');
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(clock());
    expect(calendar().textContent).toBe('Fri 1');
    expect(clock().getAttribute('aria-pressed')).toBe('true');
  });
});

it.each([['es', 'vie 1'], ['ca', 'dv. 1']])('writes weekday then number in %s, and the name holds it', async (lang, day) => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  await show(metro());
  const button = document.querySelector('.tt-row > button[aria-label*="1"]');
  expect(button.textContent).toBe(day);
  expect(button.getAttribute('aria-label').startsWith(`${day}, `)).toBe(true);
});

it('a Renfe station has the same row', async () => {
  await show(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'] }} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Timetable' }));
  await loaded();
  const group = screen.getByRole('group', { name: 'Time' });
  expect(names(group)).toEqual(['First trains', 'Now', 'Last trains', 'Fri 1, Choose day and time']);
  expect(screen.queryByRole('button', { name: /1 hour/ })).toBeNull();
  expect(document.querySelector('.tt-chips')).toBeNull();
});
