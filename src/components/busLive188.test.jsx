// @vitest-environment jsdom
// #188 L3 L4 M6: bus times count down between fetches, badges follow the fetch, stop count is translated.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import BusStopBoard from './BusStopBoard';
import ConnectingBusSection from './ConnectingBusSection';
import { clearEmtCache, fetchStopArrivals } from '../services/emtArrivalService';
import { clearMetrobusCache } from '../services/metrobusArrivalService';

const xml = (m) => `<estimacion><bus><linea>6</linea><destino>Torrefiel</destino><minutos>${m} min.</minutos></bus></estimacion>`;
const okFetch = (m) => vi.fn(async () => ({ ok: true, status: 200, text: async () => xml(m) }));
const downFetch = () => vi.fn(async () => { throw new Error('offline'); });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => { clearEmtCache(); vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 0, 0) }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); clearEmtCache(); });

describe('ConnectingBusSection (#188 L3, M6)', () => {
  const feeders = [{ stopCode: '2261', stopName: 'Xàtiva', walkMin: 2, lines: ['6'] }];

  it('counts the cached bus time down and expires it with no extra request', async () => {
    const fetchFn = okFetch(5);
    await fetchStopArrivals('2261', { fetchFn });
    const { container } = render(<ConnectingBusSection feeders={feeders} active={false} />);
    expect(container.textContent).toContain('5');
    await act(async () => { await vi.advanceTimersByTimeAsync(130_000); });
    expect(container.textContent).toContain('3');
    expect(container.textContent).not.toMatch(/Torrefiel[^]*5\s*min/);
    await act(async () => { await vi.advanceTimersByTimeAsync(400_000); });
    expect(container.textContent).not.toContain('Torrefiel');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rows that all expired show the line placeholders, not a claim of no buses', async () => {
    await fetchStopArrivals('2261', { fetchFn: okFetch(1) });
    const { container } = render(<ConnectingBusSection feeders={feeders} active={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(400_000); });
    expect(container.querySelector('[data-testid="feeder-no-arrivals"]')).toBeNull();
    expect(container.textContent).toContain('···');
  });

  it('a stop that answered with no rows keeps the no-buses text', async () => {
    await fetchStopArrivals('2261', { fetchFn: vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' })) });
    const { container } = render(<ConnectingBusSection feeders={feeders} active={false} />);
    expect(container.querySelector('[data-testid="feeder-no-arrivals"]')).not.toBeNull();
  });

  it('a failed fetch does not say that nothing more is due; an empty successful one does', async () => {
    vi.stubGlobal('fetch', downFetch());
    const failed = render(<ConnectingBusSection feeders={feeders} />);
    await flush();
    expect(failed.container.textContent).not.toContain('Nothing further due');
    expect(failed.container.textContent).toContain('No info');
    cleanup();
    clearEmtCache();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' })));
    const empty = render(<ConnectingBusSection feeders={feeders} />);
    await flush();
    expect(empty.container.textContent).toContain('Nothing further due');
  });

  it('a stop that failed before shows the waiting dots again while its retry runs (ADR-0013)', async () => {
    await fetchStopArrivals('2261', { fetchFn: downFetch() });
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container } = render(<ConnectingBusSection feeders={feeders} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(container.querySelectorAll('[data-testid="feeder-card"] .wave-dots').length).toBeGreaterThan(0);
  });

  it('a Shared Stop with one network failed and the other empty says no info; one failed and one with buses shows the buses', async () => {
    const shared = [{ stopCode: '2261', stopName: 'Xàtiva', walkMin: 2, lines: ['6'], metrobusLines: ['161'] }];
    const answer = (mb) => vi.fn(async (url) => {
      if (String(url).includes('softour')) return { ok: true, status: 200, text: async () => mb };
      throw new Error('offline');
    });
    vi.stubGlobal('fetch', answer('[]'));
    const none = render(<ConnectingBusSection feeders={shared} />);
    await flush();
    expect(none.container.textContent).not.toContain('Nothing further due');
    expect(none.container.textContent).toContain('No info');
    cleanup();
    clearEmtCache(); clearMetrobusCache();
    vi.stubGlobal('fetch', answer(JSON.stringify([{ line: '161', route: 'Paterna', estimations: [{ minutesToArrival: 40, vehicleId: 1 }] }])));
    const rows = render(<ConnectingBusSection feeders={shared} />);
    await flush();
    expect(rows.container.textContent).toContain('Paterna');
    rows.rerender(<ConnectingBusSection feeders={[]} />);
    rows.rerender(<ConnectingBusSection feeders={shared} active={false} />); // re-seeded from the caches, no fetch
    expect(rows.container.textContent).toContain('Paterna');
    expect(rows.container.textContent).not.toContain('...');
  });

  it('stops ticking on unmount', async () => {
    const { unmount } = render(<ConnectingBusSection feeders={feeders} active={false} />);
    const before = vi.getTimerCount();
    unmount();
    expect(vi.getTimerCount()).toBeLessThan(before);
  });

  it('translates the stop count', () => {
    const { container } = render(<ConnectingBusSection feeders={feeders} active={false} />);
    expect(container.textContent).toContain('1 stop');
    cleanup();
    const two = [...feeders, { stopCode: '2262', stopName: 'B', walkMin: 3, lines: ['6'] }];
    expect(render(<ConnectingBusSection feeders={two} active={false} />).container.textContent).toContain('2 stops');
  });
});

describe('BusStopBoard (#188 L3, L4)', () => {
  const stop = { stopCode: '2261', stopName: 'Xàtiva', lines: ['6'], coordinates: [-0.37, 39.47] };
  const board = () => <BusStopBoard stop={stop} theme="dark" onClose={() => {}} />;

  it('marks each row live after a fetch, and the header carries no badge', async () => {
    vi.stubGlobal('fetch', okFetch(5));
    const { container } = render(board());
    await flush();
    expect(container.querySelector('.station-arrival-due [data-testid="live"]')).not.toBeNull();
    expect(container.querySelector('.station-status-badge')).toBeNull();
    expect(container.querySelector('.station-confirmed-badge')).toBeNull();
  });

  it('shows the waiting dots and the timetable while the first fetch is pending', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container } = render(board());
    expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="live"], [data-testid="not-live"]')).toBeNull();
  });

  it('turns rows yellow when polls keep failing but the rows have not expired', async () => {
    vi.stubGlobal('fetch', okFetch(5));
    const { container } = render(board());
    await flush();
    vi.stubGlobal('fetch', downFetch());
    await act(async () => { await vi.advanceTimersByTimeAsync(100_000); });
    expect(container.textContent).toContain('Torrefiel');
    expect(container.querySelector('.station-arrival-due [data-testid="not-live"]')).not.toBeNull();
    expect(container.querySelector('.station-arrival-due [data-testid="live"]')).toBeNull();
  });

  it('expires rows that no poll renews', async () => {
    vi.stubGlobal('fetch', okFetch(1));
    const { container } = render(board());
    await flush();
    expect(container.textContent).toContain('Torrefiel');
    vi.stubGlobal('fetch', downFetch());
    await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
    expect(container.querySelector('.station-arrivals-table:not(.station-timetable-fill)')).toBeNull(); // the timetable fill may stay: stop timetables have a weekdays fallback (#245)
  });
});
