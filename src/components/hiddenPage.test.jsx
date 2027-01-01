// @vitest-environment jsdom
// Rate Budget (#341, ADR-0011): an open board asks nothing while the page is hidden and runs one round when it shows again.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import arrivalStore from '../services/arrivalStore';
import { clearEmtCache } from '../services/emtArrivalService';
import { clearMetrobusCache } from '../services/metrobusArrivalService';
import { clearRenfeCache } from '../services/renfeLiveService';
import StationPanel from './StationPanel';
import DashboardBoard from './DashboardBoard';
import BusStopBoard from './BusStopBoard';
import RenfeStationBoard from './RenfeStationBoard';

// One EMT departure of line 6 at 13:00 from stop 2261, so a board has bundled EMT timetable rows.
const emtTimetable = { calendar: { feedEnd: '20991231', dates: { 20261228: ['S'] }, stops: {} }, lines: [{ line: '6', patterns: [{ h: 'EMTHEAD', s: '2261 9999', o: '0 3' }], starts: { S: { 0: [780] } } }] };
vi.mock('../services/stationTimetableData', async (orig) => ({ ...(await orig()), loadStopTimetable: async () => emtTimetable }));

let hidden = false;
const setHidden = (value) => { hidden = value; document.dispatchEvent(new Event('visibilitychange')); };
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const count = (part) => fetch.mock.calls.filter(([u]) => String(u).includes(part)).length;
const okJson = (body) => async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(body), json: async () => body });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  arrivalStore.memory.clear(); arrivalStore.inFlightRequests.clear(); arrivalStore.rateLimitedUntil = 0; arrivalStore.resetApiRefusal();
  clearEmtCache(); clearMetrobusCache(); clearRenfeCache();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('an open Station panel asks nothing while hidden and one round on return', async () => {
  vi.stubGlobal('fetch', vi.fn(okJson({ previsiones: [] })));
  render(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3'], apiId: 14 }, geometry: { coordinates: [-0.377, 39.467] } }} theme="dark" onClose={() => {}} />);
  await tick(1000);
  const before = count('horarios-prevision'); expect(before).toBeGreaterThan(0);
  setHidden(true); await tick(10 * 60000);
  expect(count('horarios-prevision') - before).toBe(0);
  setHidden(false); await tick(100);
  expect(count('horarios-prevision') - before).toBe(before); // one round, the same size as the first
});

it('the Dashboard asks nothing while hidden and one round on return', async () => {
  vi.stubGlobal('fetch', vi.fn(okJson({ previsiones: [] })));
  render(<DashboardBoard theme="dark" onExit={() => {}} />);
  await tick(5000);
  const before = count('horarios-prevision'); setHidden(true);
  await tick(10 * 60000);
  expect(count('horarios-prevision') - before).toBe(0);
  setHidden(false); await tick(2000);
  const after = count('horarios-prevision');
  expect(after - before).toBe(before); // one sweep, the same size as the first
  await tick(2000);
  expect(count('horarios-prevision')).toBe(after); // one round, not a stream
});

const never = () => new Promise(() => {});
const MB_STOP = { stopCode: '9001', stopName: 'P', lines: ['161'], network: 'metrobus', coordinates: [-0.44, 39.5] };
const mbFetch = (times = {}, estimations = []) => vi.fn(async (url) => {
  const u = String(url);
  if (u.includes('/times')) return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(times) };
  return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(estimations) };
});

it('an open MetroBus board asks nothing while hidden and one round on return', async () => {
  vi.stubGlobal('fetch', mbFetch());
  render(<BusStopBoard stop={MB_STOP} theme="dark" onClose={() => {}} />);
  await tick(100);
  expect(count('/estimacion/')).toBe(1);
  setHidden(true); await tick(10 * 60000);
  expect(count('/estimacion/')).toBe(1);
  setHidden(false); await tick(100);
  expect(count('/estimacion/')).toBe(2);
});

it('back from hiding, a Station panel shows loading and not End of service while the round is out', async () => {
  vi.stubGlobal('fetch', vi.fn(okJson({ previsiones: [{ line: 3, trains: [{ destino: 'Aeroport', seconds: 60 }] }] }))); // gone after 10 min
  const { container } = render(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3'], apiId: 14 }, geometry: { coordinates: [-0.377, 39.467] } }} theme="dark" onClose={() => {}} />);
  await tick(1000);
  setHidden(true); await tick(10 * 60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
  expect(container.textContent).not.toMatch(/End of service|No live trains/);
});

it('back from hiding, an EMT board shows loading and not No info while the round is out', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion><bus><linea>6</linea><destino>Torrefiel</destino><minutos>2 min.</minutos></bus></estimacion>' }))); // gone after 10 min
  const { container } = render(<BusStopBoard stop={{ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] }} theme="dark" onClose={() => {}} />);
  await tick(100);
  setHidden(true); await tick(10 * 60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
  expect(container.textContent).not.toMatch(/End of service|No info/);
});

it('back from hiding, a MetroBus board shows loading and not End of service while the round is out', async () => {
  vi.stubGlobal('fetch', mbFetch({ 22: [{ minute: 30, route_short_name: '161', stop_headsign: 'Paterna' }] }, [{ line: '161', route: 'Paterna', estimations: [{ minutesToArrival: 0 }] }])); // a live bus that has left on return
  vi.setSystemTime(new Date(2026, 11, 28, 22, 40));
  const { container } = render(<BusStopBoard stop={MB_STOP} theme="dark" onClose={() => {}} />);
  await tick(100);
  setHidden(true); await tick(60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
  expect(container.textContent).not.toMatch(/End of service|No info/);
});

it('back from hiding, a MetroBus board keeps its timetable rows while the round is out and shows no End of service', async () => {
  vi.stubGlobal('fetch', mbFetch({ 12: [{ minute: 40, route_short_name: '161', stop_headsign: 'LATEHEAD' }, { minute: 50, route_short_name: '161', stop_headsign: 'LATEHEAD' }] }));
  const { container } = render(<BusStopBoard stop={MB_STOP} theme="dark" onClose={() => {}} />);
  await tick(100);
  expect(container.textContent).toContain('LATEHEAD');
  setHidden(true); await tick(60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.textContent).toContain('LATEHEAD');
  expect(container.textContent).not.toMatch(/End of service/);
});

const EMT_XML = async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' });
const returnHanging = async (stop) => {
  vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('/times') ? { ok: true, status: 200, headers: new Headers(), text: async () => '{}' } : EMT_XML())));
  const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
  await tick(100);
  setHidden(true); await tick(60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  return container;
};

it('back from hiding, a Shared Stop keeps its EMT timetable rows while the round is out', async () => {
  const container = await returnHanging({ stopCode: '2261', stopName: 'X', lines: ['6'], metrobusLines: ['161'], coordinates: [-0.37, 39.47] });
  expect(container.textContent).toContain('EMTHEAD');
  expect(container.textContent).not.toMatch(/End of service|No info/);
});

it('back from hiding, an EMT-only stop keeps its timetable rows and shows neither End of service nor No info', async () => {
  const container = await returnHanging({ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] });
  expect(container.textContent).toContain('EMTHEAD');
  expect(container.textContent).not.toMatch(/End of service|No info/);
});

it('back from hiding, a MetroBus-only stop with a 12:40 departure shows neither No info nor End of service and keeps the row', async () => {
  vi.stubGlobal('fetch', mbFetch({ 12: [{ minute: 40, route_short_name: '161', stop_headsign: 'LATEHEAD' }] }));
  const { container } = render(<BusStopBoard stop={MB_STOP} theme="dark" onClose={() => {}} />);
  await tick(100);
  setHidden(true); await tick(60000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.textContent).toContain('LATEHEAD');
  expect(container.textContent).not.toMatch(/End of service|No info/);
});

it('a MetroBus timetable of yesterday is dropped the moment the page returns on a new Service Day', async () => {
  vi.setSystemTime(new Date(2026, 11, 27, 23, 0));
  vi.stubGlobal('fetch', mbFetch({ 7: [{ minute: 30, route_short_name: '161', stop_headsign: 'SUNDAYHEAD' }], 23: [{ minute: 45, route_short_name: '161', stop_headsign: 'SUNDAYHEAD' }] }));
  const { container } = render(<BusStopBoard stop={MB_STOP} theme="dark" onClose={() => {}} />);
  await tick(100);
  expect(container.textContent).toContain('SUNDAYHEAD');
  setHidden(true); vi.setSystemTime(new Date(2026, 11, 28, 7, 0)); await tick(1000);
  fetch.mockImplementation(never);
  setHidden(false); await tick(100);
  expect(container.textContent).not.toContain('SUNDAYHEAD');
});

// The board's notices ask /api/service-status, the app's one shared read: not EMT.
const emtCalls = () => fetch.mock.calls.filter(([u]) => !String(u).includes('service-status')).length;

it('an open bus board asks EMT nothing while hidden and one round on return', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' })));
  render(<BusStopBoard stop={{ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] }} theme="dark" onClose={() => {}} />);
  await tick(100);
  const before = emtCalls(); setHidden(true);
  await tick(10 * 60000);
  expect(emtCalls() - before).toBe(0);
  setHidden(false); await tick(100);
  expect(emtCalls() - before).toBe(1);
});

it('a quick hide and show with fresh data sends no extra EMT request', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion><bus><linea>6</linea><destino>Torrefiel</destino><minutos>9 min.</minutos></bus></estimacion>' })));
  render(<BusStopBoard stop={{ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] }} theme="dark" onClose={() => {}} />);
  await tick(100);
  const before = emtCalls();
  setHidden(true); await tick(3000); setHidden(false); await tick(100);
  expect(emtCalls() - before).toBe(0);
});

it('an open Renfe board asks nothing while hidden and one round on return', async () => {
  const f = vi.fn(async () => new Response('{"header":{},"entity":[]}', { status: 200 }));
  vi.stubGlobal('fetch', f);
  render(<RenfeStationBoard station={{ id: 'renfe:69103', name: 'Sueca', lines: ['C1'] }} onClose={() => {}} />);
  await tick(100);
  const before = f.mock.calls.length; expect(before).toBeGreaterThan(0);
  setHidden(true); await tick(60 * 60000);
  expect(f.mock.calls.length - before).toBe(0);
  setHidden(false); await tick(100);
  expect(f.mock.calls.length - before).toBe(before);
});
