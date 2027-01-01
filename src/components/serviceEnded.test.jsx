// @vitest-environment jsdom
// "End of service": shown only when nothing live shows and the timetable has no departure left today.
import React from 'react';
import { render, renderHook, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

// One departure a day at 10:00 from Xàtiva (metro stop '1', bus stop '2261'); the clock decides ended or not.
const calendar = { feedEnd: '20991231', dates: { 20260615: ['S'] }, stops: { 1: 'Xàtiva' } };
const data = {
  calendar,
  lines: [
    { line: '3', patterns: [{ h: 'Colón', s: '1 2', o: '0 3' }], starts: { S: { 0: [600] } } },
    { line: '6', patterns: [{ h: 'Torrefiel', s: '2261 9999', o: '0 3' }], starts: { S: { 0: [600] } } },
  ],
};
const loadStationTimetable = vi.fn(async () => data);
const loadStopTimetable = vi.fn(async () => data);
vi.mock('../services/stationTimetableData', () => ({
  loadStationTimetable: (...a) => loadStationTimetable(...a),
  loadStopTimetable: (...a) => loadStopTimetable(...a),
}));

const { default: StationPanel } = await import('./StationPanel');
const { default: BusStopBoard } = await import('./BusStopBoard');
const { default: ConnectingBusSection } = await import('./ConnectingBusSection');
const { default: CompactMetroSection } = await import('./CompactMetroSection');
const { default: StationTimetable, useServiceEnded } = await import('./StationTimetable');
const { default: arrivalStore } = await import('../services/arrivalStore');
const { clearEmtCache } = await import('../services/emtArrivalService');

const ENDED = 'End of service';
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const setClock = (h) => vi.useFakeTimers({ now: new Date(2026, 5, 15, h, 0, 0) });
const emptyXml = () => vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion></estimacion>' }));

beforeEach(() => {
  clearEmtCache();
  arrivalStore.memory.clear();
  arrivalStore.outages.clear();
  loadStationTimetable.mockClear();
  loadStopTimetable.mockClear();
  vi.spyOn(arrivalStore, 'getStationArrivals').mockResolvedValue([]);
  vi.stubGlobal('fetch', emptyXml());
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearEmtCache(); });

const station = { properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 } };
const panel = () => <StationPanel station={station} theme="dark" onClose={() => {}} />;
const stop = { stopCode: '2261', stopName: 'Xàtiva', lines: ['6'], coordinates: [-0.37, 39.47] };
const board = () => <BusStopBoard stop={stop} theme="dark" onClose={() => {}} />;

describe('StationPanel', () => {
  it('shows only End of service when ended and settled', async () => {
    setClock(23);
    const { container } = render(panel());
    await flush();
    expect(container.textContent).toContain(ENDED);
    expect(container.textContent).not.toContain('No live trains');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
  it('says the feed is down, with no orange box, when the timetable has departures left', async () => {
    setClock(9);
    const { container } = render(panel());
    await flush();
    expect(container.textContent).not.toContain(ENDED);
    expect(container.querySelector('[data-testid="feed-down"]')).not.toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
  it('waits for the live answer before declaring the end', async () => {
    setClock(23);
    arrivalStore.getStationArrivals.mockReturnValue(new Promise(() => {}));
    const { container } = render(panel());
    await flush();
    expect(container.querySelector('[data-testid="arrivals-loading"]')).not.toBeNull();
    expect(container.textContent).not.toContain(ENDED);
  });
  it('live rows win after the last timetabled departure', async () => {
    setClock(23);
    const now = Date.now();
    arrivalStore.memory.set('10', { stationId: 10, stationName: 'Xàtiva', fetchedAt: now, arrivals: [{ line: '3', destination: 'Colón', targetTimestamp: now + 120000, isLive: true }] });
    const { container } = render(panel());
    await flush();
    expect(container.textContent).not.toContain(ENDED);
    expect(container.querySelector('[data-testid="live"]')).not.toBeNull();
  });
});

describe('BusStopBoard', () => {
  it('shows only End of service when ended and settled', async () => {
    setClock(23);
    const { container } = render(board());
    await flush();
    expect(container.textContent).toContain(ENDED);
    expect(container.textContent).not.toContain('No info');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
  it('says "No live buses" when the answer is empty and service is not over', async () => {
    setClock(9);
    const { container } = render(board());
    await flush();
    expect(container.textContent).not.toContain(ENDED);
    expect(container.querySelector('[data-testid="feed-down"]').textContent).toBe('No live buses');
  });
  it('live rows win after the last timetabled departure', async () => {
    setClock(23);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<estimacion><bus><linea>6</linea><destino>Torrefiel</destino><minutos>5 min.</minutos></bus></estimacion>' })));
    const { container } = render(board());
    await flush();
    expect(container.textContent).toContain('Torrefiel');
    expect(container.textContent).not.toContain(ENDED);
  });
});

describe('feeder card', () => {
  const feeders = [{ stopCode: '2261', stopName: 'Xàtiva', walkMin: 2, lines: ['6'], arrivals: [] }];
  it('shows End of service when ended and No info when not', async () => {
    setClock(23);
    const a = render(<ConnectingBusSection feeders={feeders} compact active={false} />);
    await flush();
    expect(a.container.textContent).toContain(ENDED);
    cleanup();
    vi.useRealTimers();
    setClock(9);
    const r = render(<ConnectingBusSection feeders={feeders} compact active={false} />);
    await flush();
    expect(r.container.textContent).toContain('No info');
    expect(r.container.textContent).not.toContain(ENDED);
  });
  it('a Shared Stop never says End of service from the EMT timetable alone: MetroBus may still run (stop 892, Monday 23:05)', async () => {
    setClock(23);
    const { container } = render(<ConnectingBusSection feeders={[{ ...feeders[0], metrobusLines: ['183'] }]} active={false} />);
    await flush();
    expect(container.textContent).not.toContain(ENDED);
  });
});

describe('CompactMetroSection card', () => {
  const nearby = [{ name: 'Xàtiva', lines: ['3'], walkMin: 2, arrivals: [], feature: { properties: { name: 'Xàtiva' } } }];
  const card = () => <CompactMetroSection isPinMode nearbyMetro={nearby} now={Date.now()} />;
  it('shows End of service when ended and the station board hint when not', async () => {
    setClock(23);
    const a = render(card());
    await flush();
    expect(a.container.textContent).toContain(ENDED);
    expect(a.container.textContent).not.toContain('check station board');
    cleanup();
    vi.useRealTimers();
    setClock(9);
    const b = render(card());
    await flush();
    expect(b.container.textContent).not.toContain(ENDED);
    expect(b.container.textContent.toLowerCase()).toContain('3');
  });
});

describe('useServiceEnded', () => {
  it('loads nothing without lines, and is false while loading', async () => {
    setClock(23);
    const { result } = renderHook(() => useServiceEnded({ stationProps: { name: 'Xàtiva' }, lineIds: [], now: Date.now() }));
    await flush();
    expect(result.current).toBe(false);
    expect(loadStationTimetable).not.toHaveBeenCalled();
  });
  it('the Timetable tab still loads without lines (it must not wait for ever)', async () => {
    setClock(9);
    render(<StationTimetable kind="bus" stopId="1" lineIds={[]} now={Date.now()} />);
    await flush();
    expect(loadStopTimetable).toHaveBeenCalledWith([]);
  });
  it('is false when the data fails to load', async () => {
    setClock(23);
    loadStationTimetable.mockRejectedValueOnce(new Error('x'));
    const { result } = renderHook(() => useServiceEnded({ stationProps: { name: 'Xàtiva' }, lineIds: ['3'], now: Date.now() }));
    await flush();
    expect(result.current).toBe(false);
  });
});
