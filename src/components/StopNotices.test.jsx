// @vitest-environment jsdom
// Notices that name a stop or Station, on its own board (#499, ADR-0033 decision 11).
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import BusStopBoard from './BusStopBoard';
import RenfeStationBoard from './RenfeStationBoard';
import StationPanel from './StationPanel';
import ServiceStatusBar from './ServiceStatusBar';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: vi.fn(async () => [{ line: '60', destination: 'X', seconds: 300 }]),
}));

const notice = (id, title, lines, over) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } }, ...over });
const closed = notice('c', 'La parada 1683 – Doctor Peset Aleixandre – Moncada está fuera de servicio por obras.', ['60', 'C3'], { start: '2026-07-28T22:00:00Z' });
const lift = (n) => notice(`l${n}`, `Beniferri: Avería en ascensor. Acceso Av de las Cortes Valencianas, ${n}`, ['1', '2'], { kind: 'access' });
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
  render(<I18nProvider>{node}</I18nProvider>);
  await loaded();
};
const lines = () => [...document.querySelectorAll('.notice-line-btn')];
const words = () => lines()[0]?.querySelector('.notice-line-text').textContent;
const withSheet = (node) => <><ServiceStatusBar open={null} setOpen={() => {}} />{node}</>; // the bar draws the sheet a button asks for
const timetable = async () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Timetable' }));
  await loaded();
};
const stop = (code) => <BusStopBoard stop={{ stopCode: code, name: 'Stop', lines: ['60'] }} onClose={() => {}} />;
const station = (name) => <StationPanel station={{ properties: { name, lines: ['1', '2'] }, geometry: { type: 'Point', coordinates: [-0.39, 39.49] } }} theme="dark" onClose={() => {}} />;

describe('a closed bus stop', () => {
  it('says so on the live tab and in the Timetable of that stop, with no mark and no badges', async () => {
    networks = { emt: [closed] };
    await show(withSheet(stop('1683')));
    expect(lines()).toHaveLength(1);
    expect(words()).toBe('Change');
    expect(lines()[0].querySelector('.ss-chips')).toBeNull();
    expect(document.querySelector('.line-mark')).toBeNull();
    fireEvent.click(lines()[0]);
    expect(screen.getByRole('article').textContent).toContain('1683');
    await timetable();
    expect(lines()).toHaveLength(1);
    expect(words()).toBe('Change');
  });

  it('is not said at another stop', async () => {
    networks = { emt: [closed] };
    await show(stop('20'));
    expect(words()).toBe('Status');
  });

  it('stands with a line’s notice in the one Notice Line', async () => {
    networks = { emt: [closed, notice('w', 'Desvío por obras', ['60'])] };
    await show(stop('1683'));
    expect(lines()).toHaveLength(1);
    expect(lines()[0].textContent).toContain('+1');
    expect(document.querySelector('.station-arrival-row .line-mark')).not.toBeNull(); // the line's own notice marks it
  });
});

describe('broken lifts', () => {
  it('show at their Station, counted, on both tabs, with no mark', async () => {
    networks = { metrovalencia: [lift(35), lift(16)] };
    await show(withSheet(station('Beniferri')));
    expect(words()).toBe('Access');
    expect(lines()[0].textContent).toContain('+1');
    expect(document.querySelector('.line-mark')).toBeNull();
    fireEvent.click(lines()[0]);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    await timetable();
    expect(words()).toBe('Access');
  });

  it('show at no other Station', async () => {
    networks = { metrovalencia: [lift(35)] };
    await show(station('Campanar'));
    expect(words()).toBe('Status');
  });
});

it('a Renfe Station says the notice that names only it, on both tabs, also without lines', async () => {
  networks = { renfe: [notice('a', 'Ascensor de la estación de Almenara se encuentra fuera de servicio.', [], { stops: ['65202'] })] };
  await show(<RenfeStationBoard station={{ id: 'renfe:65202', name: 'Almenara', lines: ['C6'] }} onClose={() => {}} />);
  expect(words()).toBe('Access');
  await timetable();
  expect(words()).toBe('Access');
  cleanup();
  resetServiceStatusSwitch();
  await show(<RenfeStationBoard station={{ id: 'renfe:65208', name: 'Vila-Real', lines: ['C6'] }} onClose={() => {}} />);
  expect(words()).toBe('Status');
});
