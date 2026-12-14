// @vitest-environment jsdom
// #199: MetroBus feeders fetch their own live times, on demand, and only for stops in the list.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ emt: vi.fn(), mb: vi.fn() }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: (...a) => h.emt(...a),
  getEmtCachedArrivals: () => null,
}));
vi.mock('../services/metrobusArrivalService', async (orig) => ({
  ...(await orig()),
  fetchMetrobusArrivals: (...a) => h.mb(...a),
}));

import ConnectingBusSection from './ConnectingBusSection';

const row = (line, minutes) => ({ line, destination: 'X', dueSeconds: minutes * 60, minutes, isLive: true, wheelchair: false });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

const mbOnly = { stopCode: '9001', stopName: 'Paterna Centre', walkMin: 2, lines: ['161'], network: 'metrobus' };
const shared = { stopCode: '2164', stopName: 'Xàtiva', walkMin: 3, lines: ['6'], metrobusLines: ['161'] };
const emtOnly = { stopCode: '1044', stopName: 'Burjassot', walkMin: 4, lines: ['4'] };

beforeEach(() => {
  h.emt.mockReset().mockResolvedValue([row('6', 5)]);
  h.mb.mockReset().mockResolvedValue([row('161', 2)]);
});
afterEach(cleanup);

describe('ConnectingBusSection with MetroBus (#199)', () => {
  it('asks MetroBus for MetroBus-only stops, EMT for EMT stops and both for a Shared Stop, once each', async () => {
    const { container } = render(<ConnectingBusSection feeders={[mbOnly, shared, emtOnly]} />);
    await flush();
    expect(h.mb.mock.calls.map((c) => c[0]).sort()).toEqual(['2164', '9001']);
    expect(h.emt.mock.calls.map((c) => c[0]).sort()).toEqual(['1044', '2164']);
    const cards = container.querySelectorAll('[data-testid="feeder-card"]');
    expect(cards[1].textContent).toContain('161');
    expect(cards[1].textContent).toContain('6');
  });

  it('a live MetroBus row carries the live mark; a row without live data the not-live mark', async () => {
    h.mb.mockResolvedValue([row('161', 2), { ...row('161', 9), isLive: false }]);
    const { container } = render(<ConnectingBusSection feeders={[mbOnly]} />);
    await flush();
    expect(container.querySelectorAll('[data-testid="live"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="not-live"]')).toHaveLength(1);
  });

  it('makes no request for a stop that is not in the list', async () => {
    render(<ConnectingBusSection feeders={[]} />);
    await flush();
    expect(h.mb).not.toHaveBeenCalled();
    expect(h.emt).not.toHaveBeenCalled();
  });
});
