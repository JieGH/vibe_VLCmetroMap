// @vitest-environment jsdom
// Usage events of the Timetable tab and the Network Status panel (#323, ADR-0029): sent from the tap, and the tab only when it is chosen.
import React from 'react';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reportUsage } from '../utils/telemetry';
import StationPanel from './StationPanel';
import BusStopBoard from './BusStopBoard';
import RenfeStationBoard from './RenfeStationBoard';
import ServiceStatusBar from './ServiceStatusBar';
import BoardStatusButton from './BoardStatusButton';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../utils/telemetry', async (orig) => ({ ...(await orig()), reportUsage: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => ({ useRenfeBoard: () => ({ rows: [], nowSec: 0 }) }));
vi.mock('../services/stationTimetableData', async (orig) => ({ ...(await orig()), loadRenfeTimetable: vi.fn(async () => null), loadMetrobusTimetable: vi.fn(async () => null) }));
vi.mock('../services/useServiceStatus', async (orig) => ({ ...(await orig()), useServiceStatus: () => ({ networks: null, now: Date.now() }) }));

beforeEach(() => { vi.mocked(reportUsage).mockClear(); globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })); });
afterEach(cleanup);

const calls = () => vi.mocked(reportUsage).mock.calls;
const timetableTab = () => screen.getAllByRole('tab').find((b) => /timetable|horari|horario/i.test(b.textContent));
const metro = (name, extra = {}) => ({ geometry: { type: 'Point', coordinates: [-0.37, 39.47] }, properties: { name, stop_id: '70', lines: ['3', '5'], ...extra } });

describe('feature_open timetable', () => {
  it('a Metro station: the tab sends its name once, opening the panel sends nothing', async () => {
    render(<StationPanel station={metro('Colón')} theme="dark" onClose={() => {}} />);
    await act(async () => {});
    expect(calls()).toEqual([]);
    fireEvent.click(timetableTab());
    expect(calls()).toEqual([['feature_open', { feature: 'timetable', name: 'Colón' }]]);
    fireEvent.click(timetableTab()); // already on it
    expect(calls()).toHaveLength(1);
  });

  it('a pin or the "Where you\'re at" hub has no name to send, because it can be an address', async () => {
    render(<StationPanel station={metro("Where you're at")} theme="dark" onClose={() => {}} />);
    await act(async () => {});
    const tab = screen.queryAllByRole('tab').find((b) => /timetable|horari|horario/i.test(b.textContent));
    if (tab) fireEvent.click(tab);
    for (const c of calls()) expect(c[1].name).toBeNull();
  });

  it('an EMT stop and a MetroBus stop, each with its network', async () => {
    const { unmount } = render(<BusStopBoard stop={{ stopCode: '1002', stopName: 'Colón', lines: ['19'], coordinates: [-0.375, 39.469] }} theme="dark" onClose={() => {}} />);
    await act(async () => {});
    fireEvent.click(timetableTab());
    expect(calls()).toEqual([['feature_open', { feature: 'timetable', name: 'Colón' }]]);
    unmount();
    vi.mocked(reportUsage).mockClear();
    render(<BusStopBoard stop={{ stopCode: '9001', stopName: 'Mocán', network: 'metrobus', lines: [], coordinates: [-0.4, 39.5] }} theme="dark" onClose={() => {}} />);
    await act(async () => {});
    fireEvent.click(timetableTab());
    expect(calls()).toEqual([['feature_open', { feature: 'timetable', name: 'MetroBus · Mocán' }]]);
  });

  it('a Renfe station', async () => {
    render(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1'] }} onClose={() => {}} />);
    await act(async () => {});
    expect(calls()).toEqual([]);
    fireEvent.click(timetableTab());
    expect(calls()).toEqual([['feature_open', { feature: 'timetable', name: 'Valencia Nord' }]]);
  });
});

describe('feature_open network_status', () => {
  it('a board’s Status button sends it; a tap on a network tab inside and closing do not', async () => {
    render(<><ServiceStatusBar /><BoardStatusButton name="Colón" network="metrovalencia" boardLines={['3']} notices={[]} /></>);
    fireEvent.click(screen.getByRole('button', { name: /^(status|estado|estat)/i }));
    expect(calls()).toEqual([['feature_open', { feature: 'network_status' }]]);
    fireEvent.click(screen.getByRole('tab', { name: /^EMT/ }));
    fireEvent.click(screen.getByRole('button', { name: /^(close|cerrar|tanca)/i }));
    await act(async () => {});
    expect(calls()).toHaveLength(1);
  });
});
