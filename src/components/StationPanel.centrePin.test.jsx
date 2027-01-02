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

describe('#338 the section keeps what it knows when the stop list or the pin changes', () => {
  const centre = [-0.3874, 39.4596]; // a spot where a 30 m move changes the four nearest stops
  const allShared = () => { h.metrobus = { split: { only: [], sharedLines: new Map(getAllBusStops().map((s) => [String(s.stopCode), ['161']])) }, lines: [] }; };
  const cardsByCode = (c) => new Map([...c.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4).map((x) => [x.textContent.match(/P-(\d+)/)?.[1], x.textContent]));
  const settle = async (r, to) => { act(() => centreGesture.setMoving(true)); r.rerender(panel(to)); act(() => centreGesture.setMoving(false)); };

  it('EMT answered, MetroBus takes 0.8 s, the pin moves 30 m at 0.3 s: the rows show', async () => {
    allShared();
    vi.stubGlobal('fetch', async (url) => { if (String(url).includes('softour')) await new Promise((res) => setTimeout(res, 800)); return net(url); });
    act(() => centreGesture.setActive(true));
    const r = render(panel(centre));
    await tick(300);
    await settle(r, [centre[0], centre[1] + 0.00027]);
    await tick(30000);
    expect(cardTexts(r.container).every((x) => x.includes('Torrefiel'))).toBe(true);
  });

  it('EMT is down and the EMT tab says so: a 30 m move that changes the stop list still says it', async () => {
    allShared();
    vi.stubGlobal('fetch', async (url) => { if (String(url).includes('emtvalencia')) throw new Error('offline'); return net(url); });
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(100);
    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    await tick(5000);
    const before = cardsByCode(r.container);
    expect([...before.values()].every((x) => x.includes('Feed is down'))).toBe(true);
    r.rerender(panel([centre[0], centre[1] + 0.00027]));
    await tick(130000);
    const after = cardsByCode(r.container);
    const kept = [...after].filter(([code]) => before.has(code));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every(([, x]) => x.includes('Feed is down'))).toBe(true);
  });

  it('rows loaded, 30 s wait, a 30 m move: the stops that stay keep their rows, and no card shows another stop', async () => {
    allShared();
    let slow = false;
    // each EMT stop answers with its own destination, so a card showing another stop's rows is caught
    vi.stubGlobal('fetch', async (url) => {
      if (slow) await new Promise((res) => setTimeout(res, 500));
      const code = String(url).match(/parada=(\d+)/)?.[1];
      return code ? { ok: true, status: 200, headers: new Headers(), text: async () => xml.replace('Torrefiel', `D${code}X`) } : net(url);
    });
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(300);
    const before = cardsByCode(r.container);
    await tick(30000);
    slow = true; // the new answers take 0.5 s: until then the card must keep the rows it has
    await settle(r, [centre[0], centre[1] + 0.00027]);
    await tick(100);
    const after = cardsByCode(r.container);
    const kept = [...after].filter(([code]) => before.has(code));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every(([code, x]) => x.includes(`D${code}X`))).toBe(true);
    expect([...after].every(([code, x]) => [...x.matchAll(/D(\d+)X/g)].every((m) => m[1] === code))).toBe(true);
  });

  it('a long drag asks for as many requests as before', async () => {
    allShared();
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(300);
    for (let i = 1; i <= 12; i += 1) { await settle(r, [centre[0], centre[1] + i * 0.00027]); await tick(400); }
    await tick(30000);
    // 10 and 10 before the fix too (measured on this drag)
    expect(emtCalls()).toBeLessThanOrEqual(10);
    expect(calls.filter((u) => u.includes('softour')).length).toBeLessThanOrEqual(10);
  });
  it('a stop that answered empty, left, and returns an hour later opens on its remembered outage, with no waiting dots (ADR-0039)', async () => {
    let slow = false;
    vi.stubGlobal('fetch', async () => {
      if (slow) await new Promise((res) => setTimeout(res, 5000));
      return { ok: true, status: 200, headers: new Headers(), text: async () => '<estimacion></estimacion>' };
    });
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(300);
    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    await tick(5000);
    expect(cardTexts(r.container).every((x) => x.includes('No live buses'))).toBe(true);
    await settle(r, [-0.3774, 39.4672]);
    await tick(5000);
    slow = true;
    await tick(3600000);
    await settle(r, centre);
    await tick(100);
    const cards = [...r.container.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4);
    expect(cards.every((x) => x.textContent.includes('No live buses'))).toBe(true);
    expect(cards.some((x) => x.querySelector('.wave-dots'))).toBe(false);
  });
  it('a stop whose rows are all past due when it returns pulses its dots while it refetches', async () => {
    let slow = false;
    vi.stubGlobal('fetch', async (url) => { if (slow) await new Promise((res) => setTimeout(res, 5000)); return net(url); });
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(300);
    await settle(r, [-0.3774, 39.4672]);
    await tick(5000);
    slow = true;
    await tick(3600000);
    await settle(r, centre);
    await tick(100);
    const cards = [...r.container.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4);
    expect(cards.every((x) => x.querySelector('.wave-dots'))).toBe(true);
  });
  it('the hub stays open while the viewer walks 141 m: a stop that stays in the list keeps its empty answer: one try a minute, no dots (ADR-0039)', async () => {
    vi.stubGlobal('fetch', async (url) => { calls.push(String(url)); return { ok: true, status: 200, headers: new Headers(), text: async () => '<estimacion></estimacion>' }; });
    const start = [-0.4030, 39.4638];
    const hub = { isPin: true, properties: { name: "Where you're at", isPin: true, lines: [] }, geometry: { type: 'Point', coordinates: start } };
    const walked = (m) => <StationPanel station={hub} userLocation={{ status: 'located', coordinates: [start[0], start[1] + m / 111195], fetchedAt: 1 }} theme="dark" variant="A" isPin onClose={() => {}} />;
    const r = render(walked(0));
    act(() => centreGesture.setActive(true));
    await tick(300);
    for (const m of [47, 94, 141]) { await tick(38000); r.rerender(walked(m)); }
    await tick(30000);
    const before = calls.length;
    await tick(60000);
    expect(calls.length - before).toBeLessThanOrEqual(FEEDER_FETCH_BATCH); // one try a minute for each card that loads
    expect([...r.container.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4).filter((x) => x.querySelector('.wave-dots'))).toHaveLength(0);
  });

  it('a stop whose only row expires after 50 s, then a 60 m move: no dots pulse without a request running', async () => {
    let slow = false;
    const soon = '<estimacion><bus><linea>E77</linea><destino>Torrefiel</destino><minutos>Pròxim</minutos></bus></estimacion>';
    vi.stubGlobal('fetch', async () => {
      if (slow) await new Promise((res) => setTimeout(res, 5000)); // new stops keep running, so a pulsing card of a kept stop is a lie
      return { ok: true, status: 200, headers: new Headers(), text: async () => soon };
    });
    allShared();
    const r = render(panel(centre));
    act(() => centreGesture.setActive(true));
    await tick(300);
    const before = cardsByCode(r.container);
    await tick(52000);
    slow = true;
    await settle(r, [centre[0], centre[1] + 0.00054]);
    await tick(100);
    const kept = [...r.container.querySelectorAll('[data-testid="feeder-card"]')].slice(0, 4).filter((x) => before.has(x.textContent.match(/P-(\d+)/)?.[1]));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.some((x) => x.querySelector('.wave-dots'))).toBe(false);
  });
});
