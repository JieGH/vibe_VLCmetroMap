// @vitest-environment jsdom
// #363: the planner data loads in the background once the Station sheet shows its arrivals, never before (Tap to Arrivals must not get slower).
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
const h = vi.hoisted(() => ({ warm: vi.fn() }));
vi.mock('../services/journeyPlanner', async (orig) => ({ ...(await orig()), warmNetwork: h.warm }));
import StationPanel from './StationPanel';
import arrivalStore from '../services/arrivalStore';

const station = { geometry: { type: 'Point', coordinates: [-0.3774, 39.4672] }, properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 } };
const row = { line: '3', destination: 'Rafelbunyol', vehicleId: '301', lineColor: '#E2001A', lineName: 'Line 3', targetTimestamp: Date.now() + 120000, isLive: true };

afterEach(() => { cleanup(); vi.restoreAllMocks(); arrivalStore.memory.clear(); h.warm.mockClear(); });

describe('StationPanel warms the planner (#363)', () => {
  const shown = () => arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: Date.now(), arrivals: [row] });
  const waiting = () => vi.spyOn(arrivalStore, 'getStationArrivals').mockImplementation(() => new Promise(() => {})); // the operator has not answered

  it('starts the load some seconds after the arrivals appear, not while the sheet waits for them', () => {
    vi.useFakeTimers();
    waiting();
    const { rerender } = render(<StationPanel station={station} theme="dark" onClose={() => {}} />);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(h.warm).not.toHaveBeenCalled();
    shown();
    rerender(<StationPanel station={station} theme="dark" onClose={() => {}} />);
    act(() => { vi.advanceTimersByTime(2900); });
    expect(h.warm).not.toHaveBeenCalled(); // a second Station may open now: its arrivals must not share the line with the load
    act(() => { vi.advanceTimersByTime(200); });
    expect(h.warm).toHaveBeenCalledWith([[-0.3774, 39.4672]]);
    vi.useRealTimers();
  });

  it('does not start when another Station opens or the sheet closes in the meantime', () => {
    vi.useFakeTimers();
    waiting(); shown();
    const { rerender, unmount } = render(<StationPanel station={station} theme="dark" onClose={() => {}} />);
    act(() => { vi.advanceTimersByTime(1500); });
    rerender(<StationPanel station={{ ...station, geometry: { type: 'Point', coordinates: [-0.37, 39.46] } }} theme="dark" onClose={() => {}} />);
    act(() => { vi.advanceTimersByTime(2000); }); // 3.5 s after the first Station, 2 s after the second
    expect(h.warm).not.toHaveBeenCalled();
    unmount();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(h.warm).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
