// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import JourneyUI from './JourneyWithPill';
import * as planHook from './useJourneyPlan';
import { createLiveFixChannel } from '../../services/liveTracking';
import { TRIP_KEY, resetTripStore, saveTrip } from '../../utils/tripStore';
import { reportRoute } from '../../utils/telemetry';

vi.mock('../../utils/telemetry', () => ({ reportUsage: vi.fn(), reportRoute: vi.fn() }));
vi.mock('../../services/emtArrivalService', () => ({ fetchStopArrivals: vi.fn(async () => []) }));
vi.mock('../../services/arrivalStore', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, default: Object.assign(Object.create(real.default), { getStationArrivals: vi.fn(async () => []) }) };
});

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); resetTripStore(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

const now = new Date();
const AT = now.getHours() * 60 + now.getMinutes();
const ORIGIN = { kind: 'user', name: 'Me', coordinates: [-0.3437, 39.4676] };
const DEST = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };
const SHEET = { kind: 'station', key: 'Colón', object: { properties: { name: 'Colón', stop_id: '70' }, geometry: { type: 'Point', coordinates: DEST.coordinates }, navigate: true } };
const stop = { kind: 'station', id: '122', name: 'Ayora', coordinates: [-0.343, 39.4664] };
const legs = [
  { type: 'walk', from: ORIGIN, to: stop, metres: 100, plannedMetres: 100, minutes: 1, platformMin: 0 },
  { type: 'ride', mode: 'metro', lines: ['5'], headsign: 'X', from: stop, to: DEST, stopIds: ['122', '70'], stopNames: ['Ayora', 'Colón'], departMin: AT + 10, arriveMin: AT + 20, departLine: '5', departHeadsign: 'X', departures: [{ atMin: AT + 10, live: false, line: '5', headsign: 'X' }] },
];
const PLAN = { origin: ORIGIN, destination: DEST, serviceDate: '2026-12-27', plannedAtMin: AT, status: 'ok', journeys: [{ id: 'j1', legs, leaveMin: AT, arriveMin: AT + 20, totalMin: 20, transfers: 0, walkMetres: 100 }] };

const plans = () => vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: PLAN, plannedAtWallMs: Math.floor(Date.now() / 60000) * 60000, loading: false, error: null });
const mount = (origin = ORIGIN) => render(<JourneyUI origin={origin} destination={DEST} tripSheet={SHEET} onBack={() => {}} fixChannel={createLiveFixChannel()} />);

describe('a trip survives a restart (#437)', () => {
  it('shows the same trip again, counts no new start, and ending it removes it from the phone', async () => {
    const spy = plans();
    const first = mount();
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    expect(reportRoute).toHaveBeenCalledWith(expect.objectContaining({ stage: 'started' }));
    const saved = localStorage.getItem(TRIP_KEY);
    expect(JSON.parse(saved)).toMatchObject({ journeyId: 'j1', sheet: { key: 'Colón' } });
    expect(saved).not.toContain('navigate');

    first.unmount(); // the system closes the app: nothing runs, so the record is put back as it was
    localStorage.setItem(TRIP_KEY, saved);
    resetTripStore();
    reportRoute.mockClear();
    spy.mockClear();

    mount(null); // no fix yet
    expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    expect(screen.queryAllByTestId('journey-row')).toHaveLength(0);
    expect(reportRoute).not.toHaveBeenCalled();
    expect(spy.mock.calls.every(([from]) => from === null)).toBe(true); // not planned again
    expect(localStorage.getItem(TRIP_KEY)).toBe(saved); // written back as it was (a dev double mount removes and writes it again)

    fireEvent.click(screen.getByTestId('journey-end'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    expect(screen.queryByTestId('journey-on-trip')).toBeNull();
    expect(localStorage.getItem(TRIP_KEY)).toBeNull();
  });

  it('another sheet does not take the trip', () => {
    plans();
    saveTrip({ sheet: { ...SHEET, key: 'Other' }, destination: DEST, plan: PLAN, plannedAtWallMs: Date.now(), journeyId: 'j1', choice: null });
    resetTripStore();
    mount();
    expect(screen.queryByTestId('journey-on-trip')).toBeNull();
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
  });
});
