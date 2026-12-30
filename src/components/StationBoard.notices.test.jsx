// @vitest-environment jsdom
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import StationTimetable, { ServiceEndedText } from './StationTimetable';
import StationPanel from './StationPanel';
import RenfeStationBoard from './RenfeStationBoard';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const notice = (id, title, lines) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } } });
const strike = notice('strike', 'Huelga: servicio interrumpido', ['5']);
const works = notice('works', 'Desvío por obras', ['3', '5', '9']);
const special = notice('special', 'Horarios especiales del 30 al 31 de diciembre', ['3']);
let networks;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async (url) => {
    if (!String(url).includes('service-status')) throw new Error('offline');
    const answer = Object.fromEntries(Object.entries(networks).map(([k, notices]) => [k, { checkedAt: new Date().toISOString(), notices }]));
    return { ok: true, json: async () => ({ networks: answer }) };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const show = async (node) => {
  render(<I18nProvider>{node}</I18nProvider>);
  await act(async () => { await new Promise((r) => setTimeout(r, 80)); }); // the timetables are lazy imports
};
const scrolled = (node) => <div style={{ overflowY: 'auto' }}>{node}</div>;
const metro = () => scrolled(<StationTimetable stationProps={station.properties} lineIds={['3', '5', '9']} now={Date.now()} pill={null} />);
const line = () => document.querySelector('.notice-line-btn');
const days = () => { fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' })); return screen.getByRole('dialog'); };
const red = () => { fireEvent.click(screen.getByRole('button', { name: /Last (trains|bus)/ })); return [...document.querySelectorAll('.station-timetable-row span')].filter((el) => el.style.color.includes('last-departure')); };

describe('the Notice Line of a day', () => {
  it('shows the most serious one with its badges and "+2", and all of them when opened', async () => {
    networks = { metrovalencia: [works, special, strike] };
    await show(metro());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Disruption');
    expect(line().querySelector('.ss-chips').textContent).toBe('5');
    expect(line().textContent).toContain('+2');
    expect(line().textContent).toContain('2 more notices');
    expect(line().textContent).not.toMatch(/stop|station/i);
    fireEvent.click(line());
    expect(screen.getAllByRole('article').map((a) => a.querySelector('.ss-kind').textContent)).toEqual(['Disruption', 'Special timetable', 'Change']);
  });

  it('dots the day with words, and no other day', async () => {
    networks = { metrovalencia: [works] };
    await show(metro());
    const dotted = within(days()).getAllByRole('button').filter((b) => b.querySelector('.tt-day-dot'));
    expect(dotted.map((b) => b.textContent)).toEqual(['Today30 Change']);
  });

  it('names the hours of a change', async () => {
    networks = { metrovalencia: [notice('h', 'Desvío entre las 17:00 y las 23:00 h', ['3', '5', '9'])] };
    networks.metrovalencia[0].start = '2026-12-29T23:00:00Z';
    await show(metro());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Change · 17:00–23:00');
    expect(line().querySelector('.ss-chips')).toBeNull();
  });
});

describe('a special timetable', () => {
  it('says the times may differ and marks no last train of its lines', async () => {
    networks = { metrovalencia: [{ ...special, lines: ['3', '5', '9'] }] };
    await show(metro());
    expect(line().textContent).toContain('Special timetable · the times here may differ');
    expect(red()).toHaveLength(0);
  });

  it('does not say End of service', async () => {
    vi.setSystemTime(new Date('2026-12-31T01:00:00Z')); // 02:00, still the 30th
    networks = { metrovalencia: [special] };
    const card = () => <ServiceEndedText stationProps={station.properties} lineIds={['3', '5', '9']} now={Date.now()}>no live trains</ServiceEndedText>;
    await show(card());
    expect(document.body.textContent).toBe('no live trains');
    cleanup();
    networks = { metrovalencia: [works] };
    await show(card());
    expect(document.body.textContent).toBe('End of service');
  });
});

it('the Metro Live tab shows a notice in force now', async () => {
  networks = { metrovalencia: [works] };
  await show(<StationPanel station={station} theme="dark" onClose={() => {}} />);
  expect(line().textContent).toContain('Change');
});

it('an EMT timetable takes EMT notices only, not those of a MetroBus line of the same number', async () => {
  networks = { emt: [], metrobus: [notice('mb', 'Desvío por obras', ['170'])] };
  const departures = [{ min: 800, line: '170', headsign: 'X', network: 'metrobus' }];
  const bus = () => scrolled(<StationTimetable kind="bus" stopId="1" lineIds={['19']} now={Date.now()} pill={null} extra={{ lines: ['170'], departures }} />);
  await show(bus());
  expect(line()).toBeNull();
  cleanup();
  networks = { emt: [notice('e', 'Desvío por obras', ['19'])] };
  await show(bus());
  expect(line().textContent).toContain('Change');
});

describe('a Renfe board', () => {
  const board = () => <RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'] }} onClose={() => {}} />;

  it('shows a Cercanías notice on Departures and on the day of the Timetable', async () => {
    networks = { renfe: [notice('r', 'Desvío por obras', ['C1'])] };
    await show(board());
    expect(line().querySelector('.ss-chips').textContent).toBe('C1');
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Timetable' })); await new Promise((r) => setTimeout(r, 200)); });
    expect(line().textContent).toContain('Change');
  });

  it('shows nothing for another network\'s C1', async () => {
    networks = { renfe: [], emt: [notice('e', 'Desvío por obras', ['C1'])] };
    await show(board());
    expect(line()).toBeNull();
  });
});

it('opened in the Timetable, the cards scroll with the board; a picked time closes them', async () => {
  networks = { metrovalencia: [works] };
  await show(metro());
  const bar = () => line().closest('[style*="sticky"], [style*="contents"]');
  expect(bar().style.position).toBe('sticky');
  fireEvent.click(line());
  expect(line().getAttribute('aria-expanded')).toBe('true');
  expect(line().closest('.notice-line').parentElement.style.display).toBe('contents');
  fireEvent.click(screen.getByRole('button', { name: 'Forward 1 hour' }));
  expect(line().getAttribute('aria-expanded')).toBe('false');
});
