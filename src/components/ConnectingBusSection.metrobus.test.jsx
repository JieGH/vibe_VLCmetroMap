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

  it('makes no request for a stop that is not in the list', async () => {
    render(<ConnectingBusSection feeders={[]} />);
    await flush();
    expect(h.mb).not.toHaveBeenCalled();
    expect(h.emt).not.toHaveBeenCalled();
  });
});

// The badge colour and number of each row, card by card.
const badgesOf = (container) => [...container.querySelectorAll('.bus-badge')].map((b) => `${b.querySelector('span').textContent} ${b.style.background}`);
const MB = 'rgb(255, 170, 0)';
const EMT = 'rgb(214, 40, 40)';
const never = () => new Promise(() => {});

describe('rows without an answer keep their network colour (#504)', () => {
  it('while the answers are pending', async () => {
    h.emt.mockImplementation(never);
    h.mb.mockImplementation(never);
    const { container } = render(<ConnectingBusSection feeders={[mbOnly, emtOnly]} />);
    await flush();
    expect(badgesOf(container)).toEqual([`161 ${MB}`, `4 ${EMT}`]);
  });

  it('beyond the first 4 stops, which are not asked yet', async () => {
    const four = ['1', '2', '3', '4'].map((stopCode) => ({ ...emtOnly, stopCode }));
    const { container } = render(<ConnectingBusSection feeders={[...four, mbOnly]} />);
    await flush();
    expect(h.mb).not.toHaveBeenCalled();
    expect(badgesOf(container).at(-1)).toBe(`161 ${MB}`);
  });

  it('on a card whose rows have all expired', async () => {
    h.mb.mockResolvedValue([{ ...row('161', 0), targetTimestamp: Date.now() - 600_000 }]);
    const { container } = render(<ConnectingBusSection feeders={[mbOnly]} />);
    await flush();
    expect(container.textContent).toContain('...');
    expect(badgesOf(container)).toEqual([`161 ${MB}`]);
  });

  it('with the MetroBus Line Mark of its line', async () => {
    h.mb.mockImplementation(never);
    const texts = { es: { title: 'Desvío por obras', body: 'Desvío' } };
    const answer = { metrobus: { checkedAt: new Date().toISOString(), notices: [{ id: 'w', kind: null, lines: ['161'], start: null, end: null, texts }] } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ networks: answer }) })));
    const { container } = render(<ConnectingBusSection feeders={[mbOnly]} />);
    await vi.waitFor(() => expect(container.querySelector('.bus-badge .line-mark')?.dataset.kind).toBe('change'));
    vi.unstubAllGlobals();
  });
});
