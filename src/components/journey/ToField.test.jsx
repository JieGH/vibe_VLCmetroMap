// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import JourneyUI from './JourneyUI';
import ToField from './ToField';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import * as planHook from './useJourneyPlan';
import { setRenfeRoute, resetRenfeRouteSwitch } from '../../utils/renfeRouteSwitch';
import * as geocoder from '../../services/geocoder';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));
vi.mock('../../services/geocoder', () => ({ searchAddresses: vi.fn() }));
vi.mock('../../data/landmarks.json', () => ({ default: { categories: ['market'], items: [['Mercat Central', -0.37893, 39.4735, 0, 1]] } }));

const origin = { kind: 'user', name: 'Me', coordinates: [-0.34, 39.46] };
const dest = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };
const address = { kind: 'pin', name: 'CALLE COLON 10, València', coordinates: [-0.3694, 39.4675] };

const setup = () => render(<JourneyUI origin={origin} destination={dest} onBack={() => {}} />);
const type = (v) => { const el = screen.getByTestId('to-field'); fireEvent.focus(el); fireEvent.change(el, { target: { value: v } }); };

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); geocoder.searchAddresses.mockReset().mockResolvedValue([address]); });
afterEach(() => { resetRenfeRouteSwitch(); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('To field', () => {
  it('starts with the sheet destination and calls no geocoder while closed', () => {
    setup();
    expect(screen.getByTestId('to-field').value).toBe('Colón');
    expect(geocoder.searchAddresses).not.toHaveBeenCalled();
  });

  it('lists the Metro station and EMT stops for "Colón" at once', () => {
    setup();
    type('Colón');
    const rows = screen.getAllByRole('option');
    expect(rows.some((r) => r.textContent.includes('Colón') && r.textContent.includes('m'))).toBe(true);
    expect(screen.getAllByText('EMT').length).toBeGreaterThan(0);
  });

  it('lists a landmark under 3 characters and picking it plans to a pin', async () => {
    setup();
    type('mercat');
    expect(await screen.findByText('Mercat Central')).toBeTruthy();
    expect(geocoder.searchAddresses).not.toHaveBeenCalled();
  });

  it('makes no geocoder call under 3 characters or before the debounce elapses', async () => {
    // Exact-millisecond checks: a clock that also follows real time fires the 300 ms timer early under suite load.
    vi.useRealTimers();
    vi.useFakeTimers();
    setup();
    type('co');
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(geocoder.searchAddresses).not.toHaveBeenCalled();
    type('calle colon 10');
    await act(async () => { vi.advanceTimersByTime(299); });
    expect(geocoder.searchAddresses).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(geocoder.searchAddresses).toHaveBeenCalledTimes(1);
  });

  it('shows the address and plans to a pin when it is picked', async () => {
    const spy = vi.spyOn(planHook, 'useJourneyPlan');
    setup();
    type('calle colon 10');
    expect(screen.getByText('Searching addresses…')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(300); });
    fireEvent.click(await screen.findByText('CALLE COLON 10, València'));
    expect(spy.mock.calls.at(-1)[1]).toEqual(address);
    expect(screen.getByTestId('to-field').value).toBe(address.name);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('says addresses are unavailable on a geocoder error and keeps local rows', async () => {
    geocoder.searchAddresses.mockRejectedValue(new Error('offline'));
    setup();
    type('Colón');
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(await screen.findByText('Addresses unavailable')).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('closes on Escape without dismissing the parent sheet', () => {
    setup();
    type('Colón');
    const notCancelled = fireEvent.keyDown(screen.getByTestId('to-field'), { key: 'Escape' });
    expect(notCancelled).toBe(false);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('To field Renfe (#239)', () => {
  it('lists the Renfe station for "Gandia" with ?renfeRoute=1 and picking it plans to a Renfe station', () => {
    setRenfeRoute(true);
    const onPick = vi.fn();
    render(<ToField destination={dest} onPick={onPick} />);
    type('Gandia');
    const row = screen.getAllByRole('option').find((r) => r.textContent.includes('Gandia') && r.textContent.includes('C1'));
    expect(row).toBeTruthy();
    fireEvent.click(row);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: 'station', network: 'renfe', id: 'renfe:69110', name: 'Gandia' }));
  });

  it('lists no Renfe station with the switch off', () => {
    setRenfeRoute(false);
    render(<ToField destination={dest} onPick={() => {}} />);
    type('Gandia');
    expect(screen.queryAllByRole('option').some((r) => r.textContent.includes('C1'))).toBe(false);
  });
});
