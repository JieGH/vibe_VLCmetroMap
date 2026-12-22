// @vitest-environment jsdom
// #235: the station sheet has a MetroBus tab; EMT and MetroBus each fetch and list only their own network.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ emt: vi.fn(), mb: vi.fn(), metrobus: null }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: (...a) => h.emt(...a),
  getEmtCachedArrivals: () => null,
}));
vi.mock('../services/metrobusArrivalService', async (orig) => ({ ...(await orig()), fetchMetrobusArrivals: (...a) => h.mb(...a) }));
vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(() => Promise.resolve([])), fetchRenfeSalidas: vi.fn(() => Promise.resolve([])), cancelledTrainNumbers: () => new Set(), RENFE_CACHE_TTL_MS: 20000,
}));
vi.mock('../data/useMetrobus', () => ({ useMetrobus: () => h.metrobus }));

import StationPanel from './StationPanel';
import { getAllBusStops } from '../data/emtData';

const coords = [-0.377375, 39.467186];
const station = { properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates: coords } };
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const codesOf = (calls) => calls.map((c) => c[0]);
const cards = (c) => [...c.querySelectorAll('[data-testid="feeder-card"]')];

beforeEach(() => {
  const near = getAllBusStops().filter((s) => s.coordinates);
  const sharedCode = String(near[0].stopCode);
  h.sharedCode = sharedCode;
  h.metrobus = {
    split: {
      only: [{ stopCode: '99001', stopName: 'MB Only', coordinates: near[0].coordinates, lines: ['161'], network: 'metrobus' }],
      sharedLines: new Map([[sharedCode, ['162']]]),
    },
    lines: [],
  };
  h.emt.mockReset().mockResolvedValue([]);
  h.mb.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

describe('MetroBus tab (#235)', () => {
  it('follows EMT, fetches only MetroBus there, and EMT fetches no MetroBus', async () => {
    const at = { ...station, geometry: { type: 'Point', coordinates: getAllBusStops()[0].coordinates } };
    const { container } = render(<StationPanel station={at} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    const tabs = screen.getAllByRole('tab').map((b) => b.getAttribute('aria-label') || b.textContent);
    expect(tabs.indexOf('MetroBus departures')).toBe(tabs.findIndex((t) => /EMT/.test(t)) + 1);

    await flush();
    h.emt.mockClear();
    fireEvent.click(screen.getByRole('tab', { name: 'MetroBus departures' }));
    await flush();
    expect(cards(container).map((c) => c.textContent).join('')).toContain('MB Only');
    expect(codesOf(h.mb.mock.calls)).toContain('99001');
    expect(codesOf(h.mb.mock.calls)).toContain(h.sharedCode);
    expect(h.emt).not.toHaveBeenCalled();

    h.mb.mockClear();
    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    await flush();
    expect(cards(container).map((c) => c.textContent).join('')).not.toContain('MB Only');
    expect(h.mb).not.toHaveBeenCalled();
    expect(codesOf(h.emt.mock.calls)).toContain(h.sharedCode);
  });

  it('Shared Stops only: each tab shows and fetches its own network, switching All, EMT, MetroBus', async () => {
    h.metrobus = { split: { only: [], sharedLines: new Map([[h.sharedCode, ['162']]]) }, lines: [] };
    const row = (line) => ({ line, destination: 'X', dueSeconds: 300, minutes: 5, isLive: true, wheelchair: false });
    h.emt.mockResolvedValue([row('E77')]);
    h.mb.mockResolvedValue([row('M88')]);
    const at = { ...station, geometry: { type: 'Point', coordinates: getAllBusStops()[0].coordinates } };
    const { container } = render(<StationPanel station={at} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    const text = () => cards(container).map((c) => c.textContent).join('');
    await flush();
    expect(text()).toContain('E77');
    expect(text()).toContain('M88');

    h.emt.mockClear(); h.mb.mockClear();
    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    await flush();
    expect(text()).toContain('E77');
    expect(text()).not.toContain('M88');
    expect(h.mb).not.toHaveBeenCalled();

    h.emt.mockClear(); h.mb.mockClear();
    fireEvent.click(screen.getByRole('tab', { name: 'MetroBus departures' }));
    await flush();
    expect(text()).toContain('M88');
    expect(text()).not.toContain('E77');
    expect(h.emt).not.toHaveBeenCalled();
  });

  it('is absent when no feeder has MetroBus lines', () => {
    h.metrobus = null;
    render(<StationPanel station={station} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    expect(screen.queryByRole('tab', { name: 'MetroBus departures' })).toBeNull();
  });
});
