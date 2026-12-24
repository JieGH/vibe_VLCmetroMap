// @vitest-environment jsdom
// #204: the bundled MetroBus timetable shows at once; today's API answer replaces it.
import React from 'react';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ mb: vi.fn(), mbTimes: vi.fn(), mbFail: vi.fn(), bundle: vi.fn() }));
vi.mock('../services/emtArrivalService', async (orig) => ({ ...(await orig()), fetchStopArrivals: async () => [], getEmtCachedArrivals: () => null, getEmtLastFailure: () => null }));
vi.mock('../services/metrobusArrivalService', async (orig) => ({
  ...(await orig()),
  fetchMetrobusArrivals: (...a) => h.mb(...a),
  fetchMetrobusTimetable: (...a) => h.mbTimes(...a),
  getMetrobusLastFailure: (...a) => h.mbFail(...a),
}));
vi.mock('../services/stationTimetableData', async (orig) => ({ ...(await orig()), loadMetrobusTimetable: (...a) => h.bundle(...a) }));

import BusStopBoard from './BusStopBoard';

const NOW = new Date(2026, 5, 15, 12, 0, 0); // Monday 20260615
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const stop = { stopCode: '9001', stopName: 'Paterna Centre', coordinates: [-0.44, 39.5], lines: ['161'], network: 'metrobus' };
const bundle = (date) => ({
  calendar: { feedEnd: '20260621', dates: { [date]: ['0'] }, weekdays: { 1: ['0'] } },
  lines: [{ line: '161', patterns: [{ h: 'Bundled Town', s: '9001 9002', o: '0 5' }], starts: { 0: { 0: [12 * 60 + 30] } } }],
});
const apiDep = { line: '161', headsign: 'Api Town', min: 12 * 60 + 40, start: 12 * 60 + 40, lineLast: 1700 };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  h.mb.mockReset().mockReturnValue(new Promise(() => {}));
  h.mbTimes.mockReset().mockReturnValue(new Promise(() => {}));
  h.mbFail.mockReset().mockReturnValue(null);
  h.bundle.mockReset().mockResolvedValue(bundle('20260615'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('BusStopBoard bundled MetroBus timetable (#204)', () => {
  it('shows fill rows and the Timetable tab from the bundle while no network call has answered', async () => {
    const { container, getByText } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(h.bundle).toHaveBeenCalledWith(['161']);
    expect(container.textContent).toContain('Bundled Town');
    fireEvent.click(getByText('Timetable'));
    await flush();
    expect(container.querySelector('[data-tt-row]')?.textContent).toContain('Bundled Town');
  });

  it('uses the weekday after the build week', async () => {
    h.bundle.mockResolvedValue(bundle('20260601'));
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Bundled Town');
  });

  it("today's API answer replaces the bundled rows", async () => {
    let answer;
    h.mbTimes.mockReturnValue(new Promise((r) => { answer = r; }));
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Bundled Town');
    await act(async () => { answer([apiDep]); });
    expect(container.textContent).toContain('Api Town');
    expect(container.textContent).not.toContain('Bundled Town');
  });

  it('an empty but successful API answer (no service today) replaces the bundle with no rows', async () => {
    h.mbTimes.mockResolvedValue([]);
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).not.toContain('Bundled Town');
  });

  it('keeps the bundle when the API call fails', async () => {
    h.mbTimes.mockResolvedValue([]);
    h.mbFail.mockImplementation((code, call) => (call === 'times' ? 'network' : null));
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Bundled Town');
  });

  it('keeps the bundled rows on a return while the new round is out, and drops them when the Service Day changes', async () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const setHidden = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await flush();
    expect(container.textContent).toContain('Bundled Town');
    setHidden(true); await act(async () => { await vi.advanceTimersByTimeAsync(60000); }); setHidden(false);
    await flush();
    expect(container.textContent).toContain('Bundled Town');
    expect(container.textContent).not.toMatch(/End of service/);
    setHidden(true); vi.setSystemTime(new Date(2026, 5, 16, 12, 0, 0)); await act(async () => { await vi.advanceTimersByTimeAsync(1000); }); // Tuesday: the bundle has no weekday 2
    setHidden(false); await flush();
    expect(container.textContent).not.toContain('Bundled Town');
    hidden = false;
  });
});
