// @vitest-environment jsdom
// #363: the planner data loads in the background once the Station sheet shows its arrivals, never before (Tap to Arrivals must not get slower).
import React from 'react';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
const h = vi.hoisted(() => ({ warm: vi.fn() }));
vi.mock('../services/journeyPlanner', async (orig) => ({ ...(await orig()), warmNetwork: h.warm }));
vi.mock('./journey/JourneyUI', () => ({ default: ({ onBack }) => <button onClick={onBack}>journey-back</button> }));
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
    expect(h.warm).toHaveBeenCalledWith([-0.3774, 39.4672]);
    vi.useRealTimers();
  });

  it('waits while the map is dragged, and is neither held back by the fixes of a walking person nor given their place', () => {
    vi.useFakeTimers();
    waiting(); shown();
    const at = (i) => <StationPanel station={station} theme="dark" onClose={() => {}} userLocation={{ status: 'located', coordinates: [-0.37701 + i * 0.00001, 39.46701] }} />;
    const { rerender } = render(at(0));
    for (let i = 0; i < 5; i += 1) { act(() => { vi.advanceTimersByTime(2000); }); window.dispatchEvent(new Event('pointermove')); }
    expect(h.warm).not.toHaveBeenCalled();
    for (let i = 1; i < 5; i += 1) { rerender(at(i)); act(() => { vi.advanceTimersByTime(1000); }); }
    expect(h.warm).toHaveBeenCalledTimes(1);
    expect(h.warm).toHaveBeenCalledWith([-0.3774, 39.4672]);
    window.dispatchEvent(new Event('pointermove'));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(h.warm).toHaveBeenCalledTimes(1);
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

describe('StationPanel started with Nav', () => {
  const nav = { ...station, navigate: true };
  const panel = (st) => <StationPanel station={st} theme="dark" onClose={() => {}} />;

  it('opens the journey at once, and closing it does not reopen it on a rerender with the same station', () => {
    vi.spyOn(arrivalStore, 'getStationArrivals').mockImplementation(() => new Promise(() => {}));
    const { rerender } = render(panel(nav));
    fireEvent.click(screen.getByText('journey-back'));
    expect(screen.queryByText('journey-back')).toBeNull();
    rerender(panel(nav));
    expect(screen.queryByText('journey-back')).toBeNull();
  });
});
