// @vitest-environment jsdom
// #197: the stop board for MetroBus-only and Shared Stops.
import React from 'react';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ emt: vi.fn(), emtFail: vi.fn(), mb: vi.fn(), mbTimes: vi.fn(), mbFail: vi.fn() }));
vi.mock('../services/emtArrivalService', async (orig) => ({
  ...(await orig()),
  fetchStopArrivals: (...a) => h.emt(...a),
  getEmtCachedArrivals: () => null,
  getEmtLastFailure: (...a) => h.emtFail(...a),
}));
vi.mock('../services/metrobusArrivalService', async (orig) => ({
  ...(await orig()),
  fetchMetrobusArrivals: (...a) => h.mb(...a),
  fetchMetrobusTimetable: (...a) => h.mbTimes(...a),
  getMetrobusLastFailure: (...a) => h.mbFail(...a),
}));

import BusStopBoard from './BusStopBoard';

const NOW = new Date(2026, 5, 15, 12, 0, 0);
const row = (line, destination, minutes) => ({
  line, destination, dueSeconds: minutes * 60, seenAt: NOW.getTime(), targetTimestamp: NOW.getTime() + minutes * 60000,
  minutes, isLive: true, wheelchair: false,
});
const dep = (line, headsign, hhmm) => { const [hh, mm] = hhmm.split(':').map(Number); return { line, headsign, min: hh * 60 + mm, start: hh * 60 + mm, lineLast: 1700 }; };
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

const mbOnly = { stopCode: '9001', stopName: 'Paterna Centre', coordinates: [-0.44, 39.5], lines: ['161', '170'], network: 'metrobus' };
const shared = { stopCode: '2164', stopName: 'Xàtiva', coordinates: [-0.37, 39.46], lines: ['6'], metrobusLines: ['161'] };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  h.emt.mockReset().mockResolvedValue([]);
  h.emtFail.mockReset().mockReturnValue(null);
  h.mb.mockReset().mockResolvedValue([]);
  h.mbTimes.mockReset().mockResolvedValue([]);
  h.mbFail.mockReset().mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Get me here at a MetroBus-only stop (#207)', () => {
  it('shows the button', async () => {
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.querySelector('[data-testid="get-me-here"]')).not.toBeNull();
  });
});

describe('BusStopBoard for MetroBus (#197)', () => {
  it('shows live rows for a MetroBus-only stop, with the MetroBus mark and no EMT fetch', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Valencia');
    expect(container.textContent).toContain('MB');
    expect(container.textContent).not.toContain('EMT');
    expect(h.emt).not.toHaveBeenCalled();
    expect(h.mb).toHaveBeenCalledWith('9001', expect.objectContaining({ lines: ['161', '170'] }));
  });

  it('a line without estimations shows its scheduled departures; a live line does not', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    h.mbTimes.mockResolvedValue([dep('161', 'Valencia', '12:30'), dep('170', 'Lliria', '12:40')]);
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Lliria');
    expect(container.textContent).toContain('12:40');
    expect(container.textContent).not.toContain('12:30');
  });

  it('live MetroBus rows carry the live mark, timetable rows carry no per-row mark, as for EMT', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    h.mbTimes.mockResolvedValue([dep('170', 'Lliria', '12:40')]);
    const { container, getByText } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    const liveRow = [...container.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('Valencia'));
    expect(liveRow.querySelector('[data-testid="live"]')).not.toBeNull();
    expect(liveRow.querySelector('[data-testid="not-live"]')).toBeNull();
    const fillRow = container.querySelector('tr.station-timetable-row');
    expect(fillRow.textContent).toContain('Lliria');
    expect(fillRow.querySelector('[data-testid="not-live"]')).toBeNull();
    fireEvent.click(getByText('Timetable'));
    await flush();
    expect(container.querySelector('[data-tt-row] [data-testid="not-live"]')).toBeNull();
  });

  it('header chips for 4-character MetroBus names never shrink or get a fixed width', async () => {
    const { container } = render(<BusStopBoard stop={{ ...mbOnly, lines: ['112A', '115'] }} theme="dark" onClose={() => {}} />);
    await flush();
    const chips = [...container.querySelectorAll('.station-header-line-badge')];
    expect(chips.map((c) => c.textContent)).toEqual(['112A', '115']);
    for (const c of chips) {
      expect(c.style.flexShrink).toBe('0');
      expect(c.style.width).toBe('');
      expect(c.style.minWidth).toBe('20px');
    }
  });

  it('both calls failing says the feed is down', async () => {
    h.mbFail.mockReturnValue('network');
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.querySelector('[data-testid="feed-down"]')?.textContent).toBe('Feed is down');
  });

  it('only the estimations failing falls back to the timetable and says so', async () => {
    h.mbFail.mockImplementation((code, call) => (call === 'est' ? 'network' : null));
    h.mbTimes.mockResolvedValue([dep('170', 'Lliria', '12:40')]);
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Lliria');
    expect(container.querySelector('[data-testid="feed-down"]')?.textContent).toBe('Feed is down');
  });

  it('the Timetable tab lists the stop timetable', async () => {
    h.mbTimes.mockResolvedValue([dep('170', 'Lliria', '12:40')]);
    const { container, getByText } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    fireEvent.click(getByText('Timetable'));
    await flush();
    expect(container.querySelector('[data-tt-row]')?.textContent).toContain('Lliria');
  });

  it('a Shared Stop is one board with both networks, both marks, and Get me here', async () => {
    h.emt.mockResolvedValue([{ line: '6', destination: 'Torrefiel', dueSeconds: 120, seenAt: NOW.getTime(), targetTimestamp: NOW.getTime() + 120000, isLive: true }]);
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const { container } = render(<BusStopBoard stop={shared} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Torrefiel');
    expect(container.textContent).toContain('Valencia');
    expect(container.textContent).toContain('EMT');
    expect(container.textContent).toContain('MB');
    expect(container.querySelector('[data-testid="get-me-here"]')).not.toBeNull();
  });

  it('at a Shared Stop one network failing does not hide the other', async () => {
    h.emt.mockRejectedValue(new Error('down'));
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const a = render(<BusStopBoard stop={shared} theme="dark" onClose={() => {}} />);
    await flush();
    expect(a.container.textContent).toContain('Valencia');
    cleanup();
    h.emt.mockResolvedValue([{ line: '6', destination: 'Torrefiel', dueSeconds: 120, seenAt: NOW.getTime(), targetTimestamp: NOW.getTime() + 120000, isLive: true }]);
    h.mb.mockRejectedValue(new Error('down'));
    const b = render(<BusStopBoard stop={shared} theme="dark" onClose={() => {}} />);
    await flush();
    expect(b.container.textContent).toContain('Torrefiel');
  });

  it('at a Shared Stop an EMT-only failure names EMT and keeps the MetroBus rows', async () => {
    h.emt.mockRejectedValue(new Error('down'));
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const { container } = render(<BusStopBoard stop={shared} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Valencia');
    expect(container.querySelector('[data-testid="feed-down"]')?.textContent).toBe('EMT: feed is down');
  });

  it('at a Shared Stop both networks failing shows one line without a name', async () => {
    h.emt.mockRejectedValue(new Error('down'));
    h.emtFail.mockReturnValue('unreachable');
    h.mbFail.mockReturnValue('unreachable');
    const { container } = render(<BusStopBoard stop={shared} theme="dark" onClose={() => {}} />);
    await flush();
    expect([...container.querySelectorAll('[data-testid="feed-down"]')].map((p) => p.textContent)).toEqual(['Feed is down']);
  });

  it('a lettered timetable line (161A) counts as live when 161 has estimations', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    h.mbTimes.mockResolvedValue([dep('161A', 'Valencia', '12:30'), dep('170', 'Lliria', '12:40')]);
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('12:40');
    expect(container.textContent).not.toContain('12:30');
  });

  it('refreshes every 20 s while open and stops on close', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const { unmount } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(h.mb).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(h.mb).toHaveBeenCalledTimes(2);
    expect(h.mb.mock.calls[1][1]).toMatchObject({ forceRefresh: true });
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(h.mb).toHaveBeenCalledTimes(2);
  });

  it('tapping a MetroBus row reports the line and its network', async () => {
    h.mb.mockResolvedValue([row('161', 'Valencia', 4)]);
    const onSelectLine = vi.fn();
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} onSelectLine={onSelectLine} />);
    await flush();
    fireEvent.click(container.querySelector('.station-arrival-row'));
    expect(onSelectLine).toHaveBeenCalledWith('161', 'metrobus');
  });

  it('opening stop B while the answer for stop A is pending never shows the rows of A', async () => {
    const stopB = { ...mbOnly, stopCode: '9002', stopName: 'Paterna Estació', coordinates: [-0.45, 39.51] };
    let answerA;
    h.mb.mockImplementation((code) => (code === '9001' ? new Promise((r) => { answerA = r; }) : Promise.resolve([row('170', 'Lliria', 7)])));
    const { container, rerender } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    rerender(<BusStopBoard stop={stopB} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Lliria');
    await act(async () => { answerA([row('161', 'Valencia', 4)]); await vi.advanceTimersByTimeAsync(0); });
    expect(container.textContent).toContain('Lliria');
    expect(container.textContent).not.toContain('Valencia');
  });

  it('a MetroBus-only stop after its last departure says End of service (#202)', async () => {
    h.mbTimes.mockResolvedValue([dep('161', 'Valencia', '11:30'), dep('170', 'Lliria', '11:45')]);
    const { container } = render(<BusStopBoard stop={mbOnly} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('End of service');
  });
});
