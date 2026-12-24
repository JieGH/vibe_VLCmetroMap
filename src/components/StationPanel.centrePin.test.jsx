// @vitest-environment jsdom
// #338: "Where you're at" with the centre pin on: bus cards keep their rows across a tab switch and a small
// pin move, and a Shared Stop keeps both networks.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const h = vi.hoisted(() => ({ metrobus: null }));
vi.mock('../services/renfeLiveService', () => ({ fetchRenfeTrains: vi.fn(() => Promise.resolve([])), fetchRenfeSalidas: vi.fn(() => Promise.resolve([])), cancelledTrainNumbers: () => new Set(), RENFE_CACHE_TTL_MS: 20000 }));
vi.mock('../data/useMetrobus', () => ({ useMetrobus: () => h.metrobus }));
import StationPanel from './StationPanel';
import { getAllBusStops } from '../data/emtData';
import { centreGesture, centreFetchPolicy, BUDGET_MAX, BUDGET_WINDOW_MS } from '../utils/centrePinBuffer';
import { FEEDER_FETCH_BATCH } from '../services/feederArrivalFetch';
import { clearEmtCache } from '../services/emtArrivalService';
import { clearMetrobusCache } from '../services/metrobusArrivalService';

const xml = '<estimacion><bus><linea>E77</linea><destino>Torrefiel</destino><minutos>50 min.</minutos></bus></estimacion>';
const mbJson = JSON.stringify([{ line: '161', route: 'Paterna', estimations: [{ minutesToArrival: 40, vehicleId: 1 }] }]);
let calls;
const net = async (url) => {
  calls.push(String(url));
  const body = String(url).includes('softour') ? mbJson : xml;
  return { ok: true, status: 200, headers: new Headers(), text: async () => body };
};
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const pin = (c) => ({ isPin: true, properties: { name: 'Map Ping', isPin: true, lines: [] }, geometry: { type: 'Point', coordinates: c } });
const loc = (c) => ({ isMapClick: true, centrePin: true, status: 'located', coordinates: c });
const c0 = getAllBusStops()[0].coordinates;
const code0 = String(getAllBusStops()[0].stopCode);
const cardTexts = (c) => [...c.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4).map((x) => x.textContent);
const emtCalls = () => calls.filter((u) => u.includes('emtvalencia')).length;
const panel = (c) => <StationPanel station={pin(c)} userLocation={loc(c)} theme="dark" variant="A" isPin onClose={() => {}} />;

beforeEach(() => { calls = []; h.metrobus = null; clearEmtCache(); clearMetrobusCache(); centreFetchPolicy.reset(); vi.useFakeTimers({ now: new Date(2026, 11, 22, 12, 0, 0) }); vi.stubGlobal('fetch', net); });
afterEach(() => { cleanup(); act(() => centreGesture.setActive(false)); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('#338 centre pin hub', () => {
  it('a long drag, 30 s, then the EMT tab: the rows appear, and the switch asks only for the shown batch', async () => {
    const r = render(panel(c0));
    act(() => centreGesture.setActive(true));
    await tick(100);
    act(() => centreGesture.setMoving(true)); r.rerender(panel([-0.3774, 39.4672])); act(() => centreGesture.setMoving(false));
    await tick(200);
    expect(cardTexts(r.container)[0]).toContain('Torrefiel');
    const dragRequests = emtCalls();
    await tick(30000);
    const before = emtCalls();
    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    await tick(25000);
    expect(cardTexts(r.container)[0]).toContain('Torrefiel');
    expect(dragRequests).toBeLessThanOrEqual(BUDGET_MAX);
    expect(emtCalls() - before).toBeLessThanOrEqual(FEEDER_FETCH_BATCH);
  });

  it('a Shared Stop keeps its MetroBus rows when the pin moves 20 m', async () => {
    h.metrobus = { split: { only: [], sharedLines: new Map([[code0, ['161']]]) }, lines: [] };
    centreGesture.setActive(true);
    const r = render(panel(c0));
    await tick(100);
    const card = () => cardTexts(r.container).find((x) => x.includes(code0)) ?? '';
    expect(card()).toContain('Paterna');
    r.rerender(panel([c0[0] + 0.0002, c0[1]]));
    await tick(15000);
    expect(card()).toContain('Paterna');
  });
});

describe('#338 the hard request budget survives a reset of the fetch anchor', () => {
  it('reset() forgets the anchor but not the requests already counted in the window', async () => {
    const { createFetchPolicy, createBudget } = await import('../utils/centrePinBuffer');
    let t = 0;
    const policy = createFetchPolicy({ budget: createBudget({ now: () => t }), now: () => t });
    const codes = Array.from({ length: BUDGET_MAX + 6 }, (_, i) => String(i));
    expect(policy.plan({ pin: c0, codes }).fetch).toHaveLength(BUDGET_MAX);
    policy.reset();
    t += BUDGET_WINDOW_MS - 1;
    expect(policy.plan({ pin: c0, codes }).fetch).toHaveLength(0);
  });
});
