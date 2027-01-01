// @vitest-environment jsdom
// #534: metro cards of the two-column view recover by themselves after a failed request, and stay fresh.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('../services/renfeLiveService', () => ({ fetchRenfeTrains: vi.fn(() => Promise.resolve([])), fetchRenfeSalidas: vi.fn(() => Promise.resolve([])), cancelledTrainNumbers: () => new Set(), RENFE_CACHE_TTL_MS: 20000 }));
vi.mock('../data/useMetrobus', () => ({ useMetrobus: () => null }));
import StationPanel from './StationPanel';
import arrivalStore from '../services/arrivalStore';

const BENIMACLET = [-0.3650, 39.4846];
const TRAINS = { previsiones: [{ line: 3, trains: [{ destino: 'Rafelbunyol', seconds: 900, vehicle: 1 }, { destino: 'Aeroport', seconds: 1500, vehicle: 2 }] }] };
let metro; // answers one metro request
let calls;
const ok = async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(TRAINS) });
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const cards = () => [...document.querySelectorAll('[data-testid="metro-card"]')];
const open = () => render(<StationPanel theme="dark" isPin onClose={() => {}}
  station={{ isPin: true, properties: { name: 'Map Ping', isPin: true, lines: [] }, geometry: { type: 'Point', coordinates: BENIMACLET } }}
  userLocation={{ isMapClick: true, status: 'located', coordinates: BENIMACLET }} />);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 12, 0, 0) });
  arrivalStore.memory.clear(); arrivalStore.inFlightRequests.clear(); arrivalStore.activeRequests = 0; arrivalStore.requestQueue = [];
  localStorage.clear(); sessionStorage.clear();
  calls = []; metro = ok;
  vi.stubGlobal('fetch', async (url) => {
    const id = String(url).match(/horarios-prevision-3\/(\d+)/)?.[1];
    if (!id) throw new TypeError('offline');
    calls.push({ id, at: Date.now() });
    return metro();
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('metro cards of the two-column view (#534)', () => {
  it('show the trains within 20 s after requests that failed', async () => {
    metro = async () => { throw new TypeError('Failed to fetch'); };
    open();
    await tick(5000);
    expect(cards().length).toBeGreaterThan(0);
    for (const c of cards()) expect(c.textContent).toContain('Official feed is down'); // with timetable rows (#560)
    metro = ok;
    await tick(15000);
    for (const c of cards()) expect(c.textContent).toContain('Rafelbunyol');
  });

  it('ask less often in a long outage: four tries in the first minute, then one a minute', async () => {
    metro = async () => { throw new TypeError('Failed to fetch'); };
    open();
    await tick(300_000);
    const { id, at } = calls[0];
    const mine = calls.filter((c) => c.id === id).map((c) => c.at - at);
    expect(mine.filter((t) => t <= 60_000)).toHaveLength(4); // the first try and 3 retries
    expect(mine.filter((t) => t > 60_000)).toHaveLength(4); // one a minute; one every 30 s would be 8
    metro = ok;
    await tick(62_000);
    for (const c of cards()) expect(c.textContent).toContain('Rafelbunyol');
  });

  it('show waiting dots, not "Tap to see more", until the first answer', async () => {
    metro = () => new Promise((resolve) => { setTimeout(() => resolve(ok()), 3000); });
    open();
    await tick(1500);
    for (const c of cards()) expect([c.querySelector('.wave-dots') !== null, c.textContent.includes('Tap to see more')]).toEqual([true, false]);
    await tick(3000);
    for (const c of cards()) expect(c.querySelector('.wave-dots')).toBeNull();
  });

  it('ask again little more than a minute after a slow answer, and never sooner than a minute after a good one', async () => {
    metro = () => new Promise((resolve) => { setTimeout(() => resolve(ok()), 2500); });
    open();
    await tick(200_000);
    const { id } = calls[0];
    const times = calls.filter((c) => c.id === id).map((c) => c.at);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    for (const g of gaps) { expect(g).toBeGreaterThanOrEqual(60_000); expect(g).toBeLessThanOrEqual(80_000); }
  });
});
