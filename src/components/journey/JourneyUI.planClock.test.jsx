// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import JourneyUI from './JourneyWithPill';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n';
import { planJourney } from '../../services/journeyPlanner';
import { fetchLegArrivals } from '../../services/journeyPlanner/liveArrivals';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn() }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn() }));

afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

const ORIGIN = { kind: 'user', name: 'Me', coordinates: [-0.3437, 39.4676] };
const DEST = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };
const STOP = { kind: 'station', id: 'renfe:65001', name: 'Sorolla', coordinates: [-0.3437, 39.4676] };
const END = { kind: 'station', id: 'renfe:65003', name: 'Nord', coordinates: [-0.37, 39.47] };
const dep = { atMin: 690, live: false, number: '30716', line: 'C1', headsign: 'Gandia' };
const ride = { type: 'ride', mode: 'renfe', lines: ['C1'], headsign: 'Gandia', from: STOP, to: END, stopIds: ['renfe:65001', 'renfe:65003'], stopNames: ['Sorolla', 'Nord'], departMin: 690, arriveMin: 700, departures: [dep] };
const walk = { type: 'walk', from: ORIGIN, to: STOP, metres: 0, plannedMetres: 0, minutes: 10, platformMin: 0 };
const PLAN = { origin: ORIGIN, destination: DEST, serviceDate: '2026-12-22', plannedAtMin: 600, status: 'ok', journeys: [{ id: 'j', legs: [walk, ride], leaveMin: 680, arriveMin: 700, totalMin: 100, transfers: 0, walkMetres: 0 }] };

describe('a live train and the minute the plan was made in (#279)', () => {
  it('plan asked for at 10:00:50: the live 11:30 train reads 11:30 (Leave by 11:30, arrive 11:40), not a minute early', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 50));
    planJourney.mockImplementation(async () => { vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 57)); return PLAN; });
    const live1130 = new Date(2026, 11, 22, 11, 30).getTime();
    fetchLegArrivals.mockImplementation(async (leg, toMin) => [{ atMin: toMin(live1130), live: true, number: '30716', line: 'C1', headsign: 'Gandia' }]);
    render(<I18nProvider><JourneyUI origin={ORIGIN} destination={DEST} onBack={() => {}} /></I18nProvider>);
    await waitFor(() => expect(screen.getByText(/Leave by/)).toBeTruthy());
    await act(async () => {}); // the live answer lands
    expect(screen.getByText('11:30')).toBeTruthy(); // no walk: the Leave by deadline is the departure itself
    expect(screen.getByText('11:40')).toBeTruthy();
    expect(screen.queryByText('11:29')).toBeNull();
  });
});
