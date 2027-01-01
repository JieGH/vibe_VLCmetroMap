// @vitest-environment jsdom
// The Board Status Button and the sheet it opens above the board (#552, ADR-0037). Real boards, real sheet.
import { readFileSync } from 'node:fs';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import ServiceStatusBar from './ServiceStatusBar';
import StationPanel from './StationPanel';
import BusStopBoard from './BusStopBoard';
import RenfeStationBoard from './RenfeStationBoard';
import FlightBoard from './FlightBoard';
import BoardSheet from './BoardSheet';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../services/emtArrivalService', async (orig) => ({ ...(await orig()), fetchStopArrivals: vi.fn(async () => [{ line: '60', destination: 'X', seconds: 300 }]) }));

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const notice = (id, title, lines) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } } });
const strike = notice('strike', 'Huelga: servicio interrumpido', ['5']);
const elsewhere = notice('far', 'Desvío por obras en otra línea', ['1']);
let networks; // network -> notices; a network left out cannot be read
const board = (list) => ({ checkedAt: '2026-12-30T10:59:50Z', stale: false, flights: list });
const flight = { no: 'VY1000', also: [], scheduled: Date.parse('2026-12-30T12:30:00Z'), expected: null, delay: null, status: 'scheduled', iata: 'BCN', city: 'Barcelona', type: 'A320', terminal: null, gate: 'B12', desks: null, belt: null, hall: null };
const flights = { departures: board([flight]), arrivals: board([]) };
globalThis.ResizeObserver = class { observe() {} disconnect() {} }; // jsdom has none

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
  networks = { metrovalencia: [] };
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async (url) => {
    if (String(url).includes('flight-timetable')) return { ok: true, text: async () => '[]' };
    if (String(url).includes('api/flights')) return { ok: true, json: async () => flights };
    if (!String(url).includes('service-status')) throw new Error('offline');
    const answer = Object.entries(networks).map(([k, list]) => [k, { checkedAt: new Date().toISOString(), notices: list }]);
    return { ok: true, json: async () => ({ networks: Object.fromEntries(answer) }) };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const wait = (ms = 320) => act(() => new Promise((r) => setTimeout(r, ms))); // past the sheet's 280 ms dismiss
const show = async (board) => {
  const view = render(<I18nProvider><ServiceStatusBar open={null} setOpen={() => {}} />{board}</I18nProvider>);
  await loaded();
  return view;
};
const metro = () => show(<StationPanel station={station} theme="dark" onClose={closeBoard} />);
const bus = (stop) => show(<BusStopBoard stop={{ name: 'Stop', ...stop }} onClose={closeBoard} />);
const closeBoard = vi.fn();
const button = () => document.querySelector('.notice-row .notice-block');
const tone = () => [...button().classList].filter((c) => c.startsWith('tone-')).join(' ');
const word = () => button().querySelector('.notice-line-text').textContent;
const name = () => button().textContent;
const sheet = () => document.querySelector('.status-sheet');
const section = () => document.querySelector('.ss-board');
const press = async () => { button().focus(); fireEvent.click(button()); await loaded(); };
const tab = async (label) => { fireEvent.click(screen.getByRole('tab', { name: label })); await loaded(); };

describe('the button in the switch row', () => {
  it('says "Status" with a neutral sign and the network status when no notice counts', async () => {
    await metro();
    expect(button().closest('.notice-row').querySelector('[role=tablist]')).not.toBeNull();
    expect(word()).toBe('Status');
    expect(name()).toContain('Metrovalencia: Normal service');
    expect(button().querySelector('svg.lucide-info')).not.toBeNull();
    expect(button().querySelector('.lucide-check')).toBeNull();
    await tab('Timetable');
    expect(word()).toBe('Status');
  });

  it('has the "?" sign when the network cannot be read', async () => {
    networks = {};
    await metro();
    expect(word()).toBe('Status');
    expect(button().querySelector('svg.lucide-circle-question-mark')).not.toBeNull();
    expect(name()).toContain('Metrovalencia: No data');
  });

  it('keeps the word, "+n" and the words of the notice block, with the network status', async () => {
    networks = { metrovalencia: [strike, notice('w', 'Desvío por obras', ['3', '5', '9'])] };
    await metro();
    expect(word()).toBe('Disruption');
    expect(button().querySelector('.notice-line-more').textContent).toBe('+1');
    expect(name()).toContain('1 more notice');
    expect(name()).toContain('Metrovalencia: Disrupted, 2 notices');
  });

  it('is not there with ?serviceStatus=0, and the switch stays at the left', async () => {
    localStorage.setItem('xarxa_service_status', '0');
    resetServiceStatusSwitch();
    await metro();
    expect(button()).toBeNull();
    expect(document.querySelector('.notice-row [role=tablist]')).not.toBeNull();
    await tab('Timetable');
    expect(document.querySelector('.notice-row [role=tablist]')).not.toBeNull();
  });
});

describe('the colour of the button (#554)', () => {
  const kind = (k, title = 'Aviso') => ({ ...notice(k, title, ['3', '5', '9']), kind: k });

  it.each([
    ['a disruption', [strike], 'tone-disruption'],
    ['a change', [kind('change', 'Obras')], 'tone-change'],
    ['a diversion', [notice('d', 'Desvío por obras', ['3'])], 'tone-change'],
    ['a special timetable', [notice('s', 'Horarios especiales del 30 al 31 de diciembre', ['3'])], 'tone-special'],
    ['the most serious of two', [notice('d', 'Desvío por obras', ['3']), strike], 'tone-disruption'],
    ['no notice', [], ''],
    ['only a notice about another line', [elsewhere], ''],
  ])('is that of %s', async (_, list, expected) => {
    networks = { metrovalencia: list };
    await metro();
    expect(tone()).toBe(expected);
  });

  it('is grey with a dashed border when the network cannot be read', async () => {
    networks = {};
    await metro();
    expect(tone()).toBe('tone-nodata');
  });

  it('is that of the day shown on the Timetable', async () => {
    networks = { metrovalencia: [{ ...strike, start: '2026-12-30T06:00:00Z', end: '2026-12-30T21:00:00Z' }] };
    await metro();
    await tab('Timetable');
    expect(tone()).toBe('tone-disruption');
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    const days = screen.getByRole('dialog');
    fireEvent.click(days.querySelectorAll('[aria-pressed]')[1]);
    fireEvent.click([...days.querySelectorAll('button')].at(-1));
    expect(tone()).toBe('');
  });
});

describe('the sheet above the board', () => {
  it('opens at the board network with the board notices first, under the station name, and not again in the list', async () => {
    networks = { metrovalencia: [elsewhere, strike], emt: [] };
    await metro();
    await press();
    expect(sheet().querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')).toMatch(/^Metrovalencia/);
    expect(section().querySelector('h3').textContent).toBe('Xàtiva');
    expect(section().querySelector('.ss-chips').textContent).toBe('5');
    const texts = [...sheet().querySelectorAll('article')].map((a) => a.textContent);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('Huelga');
    expect(texts[1]).toContain('otra línea');
    expect(section().querySelectorAll('article')).toHaveLength(1);
    expect(sheet().textContent).not.toContain('No notices in force');
    await tab(/^EMT/);
    expect(section()).toBeNull();
    expect(document.querySelector('.station-panel:not(.status-sheet)')).not.toBeNull(); // the board stays mounted
  });

  it('has no board section when no notice counts', async () => {
    await metro();
    await press();
    expect(section()).toBeNull();
    expect(sheet().textContent).toContain('No notices in force');
  });

  it('says what the opened cards said', async () => {
    networks = { metrovalencia: [notice('s', 'Horarios especiales del 30 al 31 de diciembre', ['3'])] };
    await metro();
    await press();
    expect(section().querySelector('.notice-line-said').textContent).toBe('Special timetable · the times here may differ');
    expect(sheet().querySelectorAll('article')).toHaveLength(1); // not in the folded list too
    expect(sheet().textContent).not.toContain('information notice');
  });

  it.each([
    ['Close', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
  ])('%s closes only the sheet, keeps the Timetable, day, line and scroll, and gives the focus back', async (_, dismiss) => {
    networks = { metrovalencia: [notice('w', 'Desvío por obras', ['3', '5', '9'])] };
    await metro();
    await tab('Timetable');
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    const days = screen.getByRole('dialog');
    fireEvent.click(days.querySelectorAll('[aria-pressed]')[2]);
    fireEvent.click([...days.querySelectorAll('button')].at(-1));
    const line = () => document.querySelector('[aria-label="Filter by line"] button');
    fireEvent.click(line());
    const dayButton = screen.getByRole('button', { name: /Choose day and time$/ }).getAttribute('aria-label');
    const body = document.querySelector('.station-panel-body');
    Object.defineProperty(body, 'scrollTop', { value: 300, writable: true, configurable: true });
    await press();
    await act(async () => { dismiss(); });
    await wait();
    expect(sheet()).toBeNull();
    expect(closeBoard).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Timetable' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: /Choose day and time$/ }).getAttribute('aria-label')).toBe(dayButton);
    expect(line().getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.station-panel-body')).toBe(body);
    expect(body.scrollTop).toBe(300);
    expect(document.activeElement).toBe(button());
  });

  it('shows the notices of the day on screen on the Timetable', async () => {
    networks = { metrovalencia: [{ ...strike, start: '2026-12-30T06:00:00Z', end: '2026-12-30T21:00:00Z' }] };
    await metro();
    await tab('Timetable');
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    const days = screen.getByRole('dialog');
    fireEvent.click(days.querySelectorAll('[aria-pressed]')[1]);
    fireEvent.click([...days.querySelectorAll('button')].at(-1));
    expect(word()).toBe('Status');
    await press();
    expect(section()).toBeNull();
  });

  it('goes when the board goes', async () => {
    const view = await metro();
    await press();
    view.rerender(<I18nProvider><ServiceStatusBar open={null} setOpen={() => {}} /></I18nProvider>);
    expect(sheet()).toBeNull();
  });
});

describe('at a stop of EMT and MetroBus', () => {
  const two = { stopCode: '2164', lines: ['60'], metrobusLines: ['161'] };

  it('opens at EMT without a notice, and names both networks', async () => {
    networks = { emt: [], metrobus: [] };
    await bus(two);
    expect(name()).toContain('EMT: Normal service; MetroBus: Normal service');
    await press();
    expect(sheet().querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')).toMatch(/^EMT/);
  });

  it('opens at the network of the most serious notice, and keeps each under its own tab', async () => {
    networks = { emt: [notice('e', 'Desvío por obras', ['60'])], metrobus: [notice('m', 'Huelga: servicio interrumpido', ['161'])] };
    await bus(two);
    await press();
    expect(sheet().querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')).toMatch(/^MetroBus/);
    expect(section().textContent).toContain('Huelga');
    await tab(/^EMT/);
    expect(section().textContent).toContain('Desvío');
    expect(section().textContent).not.toContain('Huelga');
  });

  it('has "?" only when neither can be read', async () => {
    networks = { metrobus: [] };
    await bus(two);
    expect(button().querySelector('.lucide-circle-question-mark')).toBeNull();
    cleanup();
    networks = {};
    await bus(two);
    expect(button().querySelector('.lucide-circle-question-mark')).not.toBeNull();
  });

  it('is there at a MetroBus-only stop, at MetroBus', async () => {
    networks = { metrobus: [] };
    await bus({ stopCode: '4053', network: 'metrobus', lines: ['161'] });
    await press();
    expect(sheet().querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')).toMatch(/^MetroBus/);
  });
});

const TABS = ['Departures', 'Arrivals', 'Timetable'];
const renfe = () => show(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'] }} onClose={closeBoard} />);
const airport = () => show(<BoardSheet onClose={closeBoard} className="flight-board" label="Flights" title="Valencia Airport" closeLabel="Close the flight board"><FlightBoard theme="dark" /></BoardSheet>);
const closeSheet = async (dismiss) => { await act(async () => { dismiss(); }); await wait(); };
const escape = () => fireEvent.keyDown(window, { key: 'Escape' });
const closeButton = () => fireEvent.click(screen.getByRole('button', { name: 'Close' }));

describe.each([
  ['a Renfe board', renfe, 'renfe', 'Renfe', 'Valencia Nord', notice('r', 'Desvío por obras', ['C1'])],
  ['the airport', airport, 'airport', 'Airport', 'Valencia Airport', { ...notice('a', 'Huelga: servicio interrumpido', []), kind: 'disruption' }],
])('the button on %s (#553)', (_, open, network, netName, boardName, counts) => {
  it('is in the row of the three tabs with and without notices', async () => {
    networks = { [network]: [] };
    await open();
    for (const t of TABS) {
      await tab(t);
      expect(button().closest('.fb-row').querySelector('[role=tablist]')).not.toBeNull();
      expect(word()).toBe('Status');
      expect(name()).toContain(`${netName}`);
    }
    cleanup();
    resetServiceStatusSwitch();
    networks = { [network]: [counts] };
    await open();
    for (const t of TABS) {
      await tab(t);
      expect(document.querySelectorAll('.notice-block')).toHaveLength(1);
      expect(word()).not.toBe('Status');
    }
  });

  it('opens its network above the board, the board notices first, and closing gives the board back', async () => {
    networks = { [network]: [counts], metrovalencia: [] };
    await open();
    await tab('Timetable');
    await press();
    expect(sheet().querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')).toMatch(new RegExp(`^${netName}`));
    expect(section().querySelector('h3').textContent).toBe(boardName);
    expect(section().querySelectorAll('article')).toHaveLength(1);
    expect(document.querySelector('.notice-line-open').closest('.status-sheet')).not.toBeNull(); // nothing opens in the board
    await closeSheet(closeButton);
    expect(sheet()).toBeNull();
    expect(closeBoard).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Timetable' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(button());
  });

  it('is not there with ?serviceStatus=0', async () => {
    localStorage.setItem('xarxa_service_status', '0');
    resetServiceStatusSwitch();
    networks = { [network]: [counts] };
    await open();
    expect(button()).toBeNull();
    expect(screen.getByRole('tablist')).toBeTruthy();
  });
});

describe('Escape above a board (#553)', () => {
  beforeEach(() => closeBoard.mockClear());
  const search = () => screen.getByRole('searchbox');
  const openFlight = () => document.querySelector('.fb-open[aria-expanded="true"]');

  it('closes only the sheet over the Flight Board: the open flight and the search text stay', async () => {
    networks = { airport: [] };
    await airport();
    fireEvent.change(search(), { target: { value: 'barc' } });
    fireEvent.click(document.querySelector('.fb-open'));
    await press();
    await closeSheet(escape);
    expect(sheet()).toBeNull();
    expect(openFlight()).not.toBeNull();
    expect(search().value).toBe('barc');
    expect(closeBoard).not.toHaveBeenCalled();
    await closeSheet(escape); // and the board's own layers answer again
    expect(openFlight()).toBeNull();
    expect(search().value).toBe('barc');
  });

  it('closes the sheet before the day sheet left open in the airport Timetable', async () => {
    networks = { airport: [] };
    await airport();
    await tab('Timetable');
    fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
    await press();
    await closeSheet(escape);
    expect(sheet()).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeNull();
  });

  it('keeps the text of a Renfe search', async () => {
    networks = { renfe: [] };
    await renfe();
    fireEvent.change(search(), { target: { value: 'gan' } });
    await press();
    await closeSheet(escape);
    expect(sheet()).toBeNull();
    expect(search().value).toBe('gan');
    expect(closeBoard).not.toHaveBeenCalled();
  });
});

// The review of #553.
it('closes the sheet, without a crash, when the answer then leaves the airport out', async () => {
  const real = globalThis.fetch;
  let answer;
  globalThis.fetch = vi.fn((url) => (String(url).includes('service-status') ? new Promise((r) => { answer = r; }) : real(url)));
  await airport();
  await press();
  expect(sheet()).not.toBeNull();
  await act(async () => answer({ ok: true, json: async () => ({ networks: { renfe: { checkedAt: new Date().toISOString(), notices: [] } } }) }));
  expect(sheet()).toBeNull();
  expect(button()).toBeNull();
  expect(screen.getByRole('tablist')).toBeTruthy();
});

it('shows another tab when the answer leaves out the airport tab of a sheet that a Metro board opened', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  networks = { metrovalencia: [], airport: [] };
  await metro();
  await press();
  fireEvent.click(document.getElementById('ss-tab-airport'));
  networks = { metrovalencia: [] };
  await act(async () => { vi.advanceTimersByTime(6 * 60_000); });
  await loaded();
  expect(document.getElementById('ss-tab-airport')).toBeNull();
  expect(document.getElementById('ss-tab-metrovalencia').getAttribute('aria-selected')).toBe('true');
});

it('hides the Flight Board under the status sheet, and never the sheet', async () => {
  const rules = [...readFileSync('src/index.css', 'utf8').matchAll(/\n([^{}\n]+)\{ visibility: hidden; \}/g)].map(([, s]) => s.trim()).filter((s) => s.includes('.status-sheet'));
  const hidden = (el) => rules.some((s) => el.matches(s));
  networks = { airport: [] };
  render(<I18nProvider><div className="app-container"><ServiceStatusBar open={null} setOpen={() => {}} /><BoardSheet onClose={closeBoard} className="flight-board" label="Flights" title="Valencia Airport" closeLabel="Close the flight board"><FlightBoard theme="dark" /></BoardSheet></div></I18nProvider>);
  await loaded();
  const flightBoard = () => document.querySelector('.flight-board');
  expect(hidden(flightBoard())).toBe(false);
  await press();
  expect(hidden(flightBoard())).toBe(true);
  expect(hidden(sheet())).toBe(false);
  await closeSheet(closeButton);
  expect(hidden(flightBoard())).toBe(false);
  expect(document.activeElement).toBe(button());
});

it.each([
  ['a Metro board', metro, 'Choose day and time'],
  ['a bus board', () => bus({ stopCode: '2164', lines: ['60'] }), 'Choose day and time'],
  ['a Renfe board', renfe, 'Choose day and time'],
])('Escape closes the status sheet, then the day sheet of %s', async (_, open, pick) => {
  closeBoard.mockClear();
  await open();
  await tab('Timetable');
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(pick) }));
  expect(screen.queryByRole('dialog')).not.toBeNull();
  await press();
  await closeSheet(escape);
  expect(sheet()).toBeNull();
  expect(screen.queryByRole('dialog')).not.toBeNull();
  await closeSheet(escape);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(closeBoard).not.toHaveBeenCalled();
});

it('leaves Escape to the End trip dialog over a day sheet', async () => {
  await metro();
  await tab('Timetable');
  fireEvent.click(screen.getByRole('button', { name: /Choose day and time/ }));
  const endTrip = document.body.appendChild(document.createElement('div'));
  endTrip.setAttribute('role', 'alertdialog');
  escape();
  expect(screen.queryByRole('dialog')).not.toBeNull();
  endTrip.remove();
});

it('the airport has no button when the server leaves its network out', async () => {
  networks = { renfe: [] };
  await airport();
  expect(screen.getByRole('tablist')).toBeTruthy();
  expect(button()).toBeNull();
});
