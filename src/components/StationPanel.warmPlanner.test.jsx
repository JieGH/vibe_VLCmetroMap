// @vitest-environment jsdom
// #363: the planner data loads in the background once the Station sheet shows its arrivals, never before (Tap to Arrivals must not get slower).
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
const h = vi.hoisted(() => ({ warm: vi.fn() }));
vi.mock('../services/journeyPlanner', async (orig) => ({ ...(await orig()), warmNetwork: h.warm }));
import StationPanel from './StationPanel';
import arrivalStore from '../services/arrivalStore';

const station = { geometry: { type: 'Point', coordinates: [-0.3774, 39.4672] }, properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 } };
const row = { line: '3', destination: 'Rafelbunyol', vehicleId: '301', lineColor: '#E2001A', lineName: 'Line 3', targetTimestamp: Date.now() + 120000, isLive: true };

afterEach(() => { cleanup(); vi.restoreAllMocks(); arrivalStore.memory.clear(); h.warm.mockClear(); });

describe('StationPanel warms the planner (#363)', () => {
  it('starts the load when the arrivals appear, not while the sheet waits for them', () => {
    vi.spyOn(arrivalStore, 'getStationArrivals').mockImplementation(() => new Promise(() => {})); // the operator has not answered
    const panel = <StationPanel station={station} theme="dark" onClose={() => {}} />;
    const { rerender } = render(panel);
    expect(h.warm).not.toHaveBeenCalled();
    arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: Date.now(), arrivals: [row] });
    rerender(<StationPanel station={station} theme="dark" onClose={() => {}} />);
    expect(h.warm).toHaveBeenCalledWith([[-0.3774, 39.4672]]);
  });
});
