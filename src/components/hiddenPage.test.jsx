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

it('the Dashboard asks nothing while hidden', async () => {
  vi.stubGlobal('fetch', vi.fn(okJson({ previsiones: [] })));
  render(<DashboardBoard theme="dark" onExit={() => {}} />);
  await tick(5000);
  const before = count('horarios-prevision'); setHidden(true);
  await tick(10 * 60000);
  expect(count('horarios-prevision') - before).toBe(0);
});

it('an open bus board asks EMT nothing while hidden and one round on return', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' })));
  render(<BusStopBoard stop={{ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] }} theme="dark" onClose={() => {}} />);
  await tick(100);
  const before = fetch.mock.calls.length; setHidden(true);
  await tick(10 * 60000);
  expect(fetch.mock.calls.length - before).toBe(0);
  setHidden(false); await tick(100);
  expect(fetch.mock.calls.length - before).toBe(1);
});

it('a quick hide and show with fresh data sends no extra EMT request', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' })));
  render(<BusStopBoard stop={{ stopCode: '2261', stopName: 'X', lines: ['6'], coordinates: [-0.37, 39.47] }} theme="dark" onClose={() => {}} />);
  await tick(100);
  const before = fetch.mock.calls.length;
  setHidden(true); await tick(3000); setHidden(false); await tick(100);
  expect(fetch.mock.calls.length - before).toBe(0);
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
