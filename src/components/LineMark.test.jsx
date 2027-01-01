// @vitest-environment jsdom
// The Line Mark on the badges and the Notice Line of the bus boards (#498, ADR-0033 decision 10).
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import BusStopBoard from './BusStopBoard';
import BusLineInspector from './BusLineInspector';
import CompactMetroSection from './CompactMetroSection';
import ConnectingBusSection from './ConnectingBusSection';
import RenfeConnectingTrains from './RenfeConnectingTrains';
import RenfeStationBoard from './RenfeStationBoard';
import StationPanel from './StationPanel';
import { Notice } from './NoticeCard';
import ServiceStatusBar from './ServiceStatusBar';
import arrivalStore from '../services/arrivalStore';
import { fetchMetrobusTimetable } from '../services/metrobusArrivalService';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: vi.fn(async () => [{ line: '19', destination: 'X', seconds: 300 }, { line: 'C1', destination: 'Y', seconds: 400 }]),
}));
vi.mock('../services/metrobusArrivalService', async (orig) => ({
  ...(await orig()),
  fetchMetrobusArrivals: vi.fn(async () => [{ line: '130B', destination: 'Z', seconds: 500 }]),
  fetchMetrobusTimetable: vi.fn(async () => []),
}));

const notice = (id, title, lines, over) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } }, ...over });
const works = (...lines) => notice(`w${lines}`, 'Desvío por obras', lines);
const strike = (...lines) => notice(`s${lines}`, 'Huelga: servicio interrumpido', lines);
let networks;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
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

// The boards' timetables are lazy imports: wait for them, not for a fixed time that a loaded machine outlasts. Twice: what the first brings may import more.
const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const show = async (node) => {
  const out = render(<I18nProvider>{node}</I18nProvider>);
  await loaded();
  return out;
};
// "19:change" for each badge of the found elements, "19" for one without a mark.
const badges = (sel) => [...document.querySelectorAll(sel)].map((b) => {
  const sign = b.querySelector('.line-mark');
  const name = b.textContent.replace(/ (Diversion|Disruption)$/, '');
  if (!sign) return name;
  expect(sign.getAttribute('aria-hidden')).toBe('true');
  expect(b.textContent).toBe(`${name} ${sign.dataset.kind === 'change' ? 'Diversion' : 'Disruption'}`);
  return `${name}:${sign.dataset.kind}`;
});
const line = () => document.querySelector('.notice-line-btn');

describe('a bus stop board', () => {
  const stop = { stopCode: '20', name: 'Stop', lines: ['19', 'C1'], metrobusLines: ['130B'] };
  const board = () => <BusStopBoard stop={stop} onClose={() => {}} />;

  it('marks each line within its own network and says why above the departures', async () => {
    networks = { emt: [works('19'), works('130B')], metrobus: [strike('130B')], renfe: [strike('C1')] };
    await show(<><ServiceStatusBar />{board()}</>); // ServiceStatusBar draws the sheet
    expect(badges('.station-arrival-row .station-line-badge')).toEqual(['19:change', 'C1', '130B:disruption']);
    expect(line().querySelector('.notice-line-text').textContent).toBe('Disruption');
    expect(line().querySelector('.ss-chips').textContent).toBe('130B');
    expect(line().textContent).toContain('+1');
    fireEvent.click(line());
    expect(document.querySelectorAll('.ss-board article')).toHaveLength(1); // MetroBus's under its tab; EMT's under its own
    expect(document.querySelector('.station-header-meta .line-mark')).toBeNull();
  });

  it('has no mark for a special timetable, only the notice block (#525), and nothing for a line that does not stop here', async () => {
    networks = { emt: [notice('sp', 'Horarios especiales el 30 de diciembre', ['19'])], metrobus: [] };
    await show(board());
    expect(line().textContent).toContain('Special');
    expect(document.querySelector('.line-mark')).toBeNull();
    cleanup();
    resetServiceStatusSwitch();
    networks = { emt: [notice('sp', 'Desvío por obras', ['99'])], metrobus: [] };
    await show(board());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Status');
    expect(document.querySelector('.line-mark')).toBeNull();
  });
});

it('the Connecting Buses cards mark their rows by network', async () => {
  networks = { emt: [works('19')], metrobus: [works('C1')] };
  await show(<ConnectingBusSection feeders={[{ stopCode: '20', stopName: 'S', walkMin: 2, lines: ['19', 'C1'], metrobusLines: ['130B'] }]} />);
  expect(badges('.bus-badge')).toEqual(['19:change', 'C1', '130B']);
});

it('the trains of a placed pin mark their rows, not the header badges of a card', async () => {
  networks = { metrovalencia: [works('3')] };
  vi.spyOn(arrivalStore, 'getStationArrivals').mockResolvedValue([]); // a feed that answers: the card keeps the stored rows
  arrivalStore.memory.set('903', { fetchedAt: Date.now(), arrivals: [{ line: '3', destination: 'X', targetTimestamp: Date.now() + 300_000 }] });
  await show(<CompactMetroSection isPinMode nearbyMetro={[{ feature: { properties: { name: 'Colón', apiId: 903, lines: ['3'] } }, walkMin: 2 }]} />);
  expect(badges('.line-mark').length).toBe(1);
  expect(document.querySelector('[data-testid="metro-card"] > div:first-child .line-mark')).toBeNull();
});

it('the Metro live board marks its rows', async () => {
  networks = { metrovalencia: [works('3')] };
  const at = Date.now();
  arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: at, arrivals: [
    { line: '3', destination: 'Rafelbunyol', targetTimestamp: at + 120_000 }, { line: '5', destination: 'Aeroport', targetTimestamp: at + 300_000 }] });
  const station = { properties: { name: 'Xàtiva', lines: ['3', '5'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
  await show(<StationPanel station={station} theme="dark" onClose={() => {}} />);
  expect(badges('.station-arrival-row .station-line-badge').slice(0, 2)).toEqual(['3:change', '5']);
});

it('the Connecting Trains cards and the Renfe board mark Cercanías lines', async () => {
  networks = { renfe: [works('C1', 'C2', 'C3', 'C5', 'C6')], emt: [] };
  await show(<RenfeConnectingTrains coords={[-0.3774, 39.4667]} />);
  const cards = badges('.renfe-connecting-trains .station-line-badge');
  expect(cards.length).toBeGreaterThan(0);
  expect(cards.every((b) => b.endsWith(':change'))).toBe(true);
  cleanup();
  resetServiceStatusSwitch();
  await show(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2', 'C3', 'C5', 'C6'] }} onClose={() => {}} />);
  const rows = badges('.station-arrival-row .station-line-badge').filter((b) => /^C\d/.test(b));
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((b) => b.endsWith(':change'))).toBe(true);
});

it('the Line Card lists every change and disruption in force for its line', async () => {
  const old = notice('old', 'Desvío por obras', ['19'], { start: '2026-11-01T00:00:00Z' });
  networks = { emt: [old, strike('19'), works('7')] };
  await show(<BusLineInspector line={{ id: '19', name: 'Line 19' }} onClose={() => {}} />);
  expect(line().textContent).toContain('Disruption');
  expect(line().textContent).toContain('+1');
});

it('a notice of one day shows its date once', () => {
  const n = { ...notice('d', 'Desvío', []), kind: 'change', group: 'new', start: '2026-12-29T23:00:00Z', end: '2026-12-30T22:59:00Z' };
  render(<Notice network="emt" n={n} language="en" now={Date.now()} t={(k, v) => (k === 'serviceStatus.range' ? `${v.from} to ${v.to}` : k)} />);
  expect(document.querySelector('.ss-date').textContent).toBe('30 Dec');
});

describe('a line that is not listed but has a live row, and the timetable rows below (#498)', () => {
  it('a bus stop board marks it and says why', async () => {
    networks = { emt: [works('C1')], metrobus: [] };
    await show(<BusStopBoard stop={{ stopCode: '702', name: 'Stop', lines: ['19'] }} onClose={() => {}} />);
    expect(badges('.station-arrival-row .station-line-badge')).toEqual(['19', 'C1:change']);
    expect(line().querySelector('.notice-line-text').textContent).toBe('Diversion');
  });

  it('a stop card of the split view marks it', async () => {
    networks = { emt: [works('C1')] };
    await show(<ConnectingBusSection feeders={[{ stopCode: '703', stopName: 'Stop', lines: ['19'] }]} />);
    expect(badges('.bus-badge')).toContain('C1:change');
  });

  it('the Metro board marks it', async () => {
    networks = { metrovalencia: [works('5')] };
    const at = Date.now();
    arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: at, arrivals: [{ line: '5', destination: 'Aeroport', targetTimestamp: at + 300_000 }] });
    await show(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } }} theme="dark" onClose={() => {}} />);
    expect(badges('.station-arrival-row .station-line-badge')[0]).toBe('5:change');
    expect(line()).not.toBeNull();
  });

  it('timetable rows below the live rows have the mark of their line', async () => {
    networks = { metrovalencia: [works('3')] };
    const at = Date.now();
    arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: at, arrivals: [{ line: '5', destination: 'Aeroport', targetTimestamp: at + 300_000 }] });
    await show(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3', '5'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } }} theme="dark" onClose={() => {}} />);
    const filled = badges('.station-timetable-row .station-line-badge');
    expect(filled).toContain('3:change');
    expect(filled.every((b) => !b.startsWith('3') || b === '3:change')).toBe(true);
  });

  it('the MetroBus timetable rows of a bus stop too', async () => {
    networks = { emt: [], metrobus: [works('136C')] };
    fetchMetrobusTimetable.mockResolvedValue([{ line: '136C', min: 13 * 60, headsign: 'Z' }]);
    await show(<BusStopBoard stop={{ stopCode: '20', name: 'Stop', lines: ['19'], metrobusLines: ['130B', '136C'] }} onClose={() => {}} />);
    expect(badges('.station-timetable-row .station-line-badge').filter((b) => b.startsWith('136C'))).toEqual(['136C:change']);
  });
});

it('a Connecting Trains card says the marked lines in its label', async () => {
  networks = { renfe: [works('C1', 'C2', 'C3', 'C5', 'C6')] };
  await show(<RenfeConnectingTrains coords={[-0.3774, 39.4667]} onSelectRenfeStation={() => {}} />);
  expect(screen.getAllByRole('button')[0].getAttribute('aria-label')).toMatch(/^Open .*, C\d: Diversion/);
});
