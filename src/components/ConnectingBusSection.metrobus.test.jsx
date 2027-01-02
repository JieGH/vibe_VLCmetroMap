// @vitest-environment jsdom
// #199: MetroBus feeders fetch their own live times, on demand, and only for stops in the list.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ emt: vi.fn(), mb: vi.fn(), emtCached: vi.fn() }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: (...a) => h.emt(...a),
  getEmtCachedArrivals: (...a) => h.emtCached(...a),
}));
vi.mock('../services/metrobusArrivalService', async (orig) => ({
  ...(await orig()),
  fetchMetrobusArrivals: (...a) => h.mb(...a),
}));

import ConnectingBusSection from './ConnectingBusSection';
import { centreGesture } from '../utils/centrePinBuffer';

const row = (line, minutes) => ({ line, destination: 'X', dueSeconds: minutes * 60, minutes, isLive: true, wheelchair: false });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

const mbOnly = { stopCode: '9001', stopName: 'Paterna Centre', walkMin: 2, lines: ['161'], network: 'metrobus' };
const shared = { stopCode: '2164', stopName: 'Xàtiva', walkMin: 3, lines: ['6'], metrobusLines: ['161'] };
const emtOnly = { stopCode: '1044', stopName: 'Burjassot', walkMin: 4, lines: ['4'] };

beforeEach(() => {
  h.emt.mockReset().mockResolvedValue([row('6', 5)]);
  h.mb.mockReset().mockResolvedValue([row('161', 2)]);
  h.emtCached.mockReset().mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  centreGesture.setActive(false);
  vi.unstubAllGlobals();
});

describe('ConnectingBusSection with MetroBus (#199)', () => {
  it('asks MetroBus for MetroBus-only stops, EMT for EMT stops and both for a Shared Stop, once each', async () => {
    const { container } = render(<ConnectingBusSection feeders={[mbOnly, shared, emtOnly]} />);
    await flush();
    expect(h.mb.mock.calls.map((c) => c[0]).sort()).toEqual(['2164', '9001']);
    expect(h.emt.mock.calls.map((c) => c[0]).sort()).toEqual(['1044', '2164']);
    const cards = container.querySelectorAll('[data-testid="feeder-card"]');
    expect([...cards[1].querySelectorAll('.bus-badge')].map((b) => b.querySelector('span').textContent)).toEqual(['161', '6']);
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
    h.mb.mockResolvedValueOnce([{ ...row('161', 0), targetTimestamp: Date.now() - 600_000 }]).mockImplementation(never);
    const { container } = render(<ConnectingBusSection feeders={[mbOnly]} />);
    await flush();
    expect(container.textContent).toContain('...');
    expect(container.querySelector('.wave-dots')).not.toBeNull(); // the operator is being asked (#566)
    expect(badgesOf(container)).toEqual([`161 ${MB}`]);
  });

  it('with the MetroBus Line Mark of its line', async () => {
    h.mb.mockImplementation(never);
    const texts = { es: { title: 'Desvío por obras', body: 'Desvío' } };
    const answer = { metrobus: { checkedAt: new Date().toISOString(), notices: [{ id: 'w', kind: null, lines: ['161'], start: null, end: null, texts }] } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ networks: answer }) })));
    const { container } = render(<ConnectingBusSection feeders={[mbOnly]} />);
    await vi.waitFor(() => expect(container.querySelector('.bus-badge .line-mark')?.dataset.kind).toBe('change'));
  });
});

// EMT and MetroBus both number a stop 721, 57 m apart (#505).
const emt721 = { stopCode: '721', stopName: 'Sant Valero', walkMin: 1, lines: ['14', '35', '6'] };
const mb721 = { stopCode: '721', stopName: 'Sant Valero', walkMin: 2, lines: ['183'], network: 'metrobus' };
const emtRows = [row('14', 3), row('35', 4), row('6', 5)];
const linesByCard = (container) => [...container.querySelectorAll('[data-testid="feeder-card"]')]
  .map((card) => [...card.querySelectorAll('.bus-badge')].map((b) => b.querySelector('span').textContent).join(' '));

describe('an EMT and a MetroBus stop with the same number (#505)', () => {
  beforeEach(() => {
    h.emt.mockResolvedValue(emtRows);
    h.mb.mockResolvedValue([row('183', 2)]);
  });

  it('asks each operator once with 721 and each card shows only its own lines', async () => {
    const { container } = render(<ConnectingBusSection feeders={[emt721, mb721]} />);
    await flush();
    expect(h.emt.mock.calls.map((c) => c[0])).toEqual(['721']);
    expect(h.mb.mock.calls.map((c) => c[0])).toEqual(['721']);
    expect(linesByCard(container)).toEqual(['14 35 6', '183']);
  });

  it.each([['', false], [' under the centre pin', true]])('keeps exactly one card per stop when the list changes order%s', async (_, centred) => {
    centreGesture.setActive(centred);
    const section = (feeders) => <ConnectingBusSection feeders={feeders} stationCoords={[-0.37196, 39.463354]} />;
    const { container, rerender } = render(section([emtOnly, emt721, mb721]));
    await flush();
    for (const feeders of [[emt721, mb721, emtOnly], [emtOnly, mb721, emt721], [mb721, emt721, emtOnly]]) {
      rerender(section(feeders));
      await flush();
      expect(linesByCard(container)).toEqual(feeders.map((s) => (s === mb721 ? '183' : '14 35 6')));
    }
  });

  describe('under the centre pin, where the fetch policy decides', () => {
    beforeEach(() => centreGesture.setActive(true));
    const pin = [-0.37196, 39.463354]; // EMT 721

    it('asks each operator once with 721', async () => {
      const { container } = render(<ConnectingBusSection feeders={[emt721, mb721]} stationCoords={pin} />);
      await flush();
      expect(h.emt.mock.calls.map((c) => c[0])).toEqual(['721']);
      expect(h.mb.mock.calls.map((c) => c[0])).toEqual(['721']);
      expect(linesByCard(container)).toEqual(['14 35 6', '183']);
    });

    it('never seeds the MetroBus card from a cached EMT answer, and still asks MetroBus', async () => {
      h.emtCached.mockImplementation((code) => (code === '721' ? emtRows : null));
      const { container } = render(<ConnectingBusSection feeders={[emt721, mb721]} stationCoords={pin} />);
      await flush();
      expect(h.emt).not.toHaveBeenCalled();
      expect(h.mb.mock.calls.map((c) => c[0])).toEqual(['721']);
      expect(linesByCard(container)).toEqual(['14 35 6', '183']);
    });
  });
});
