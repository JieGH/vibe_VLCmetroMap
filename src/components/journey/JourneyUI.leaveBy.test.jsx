// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import JourneyUI from './JourneyWithPill';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import * as planHook from './useJourneyPlan';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const origin = { lat: 39.47, lon: -0.376, name: 'Here' };
const destination = { lat: 39.46, lon: -0.37, name: 'Colón' };

// A plan made "now" at service-day minute `base`, whose first ride leaves at `leaveMin`.
const show = (base, leaveMin, lang = 'en') => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const ride = SAMPLE_JOURNEY_PLAN.journeys[0].legs.find((l) => l.type === 'ride');
  const j = { ...SAMPLE_JOURNEY_PLAN.journeys[0], leaveMin, legs: [{ ...ride, departMin: leaveMin, departures: [{ atMin: leaveMin, live: false }] }] };
  vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, plannedAtMin: base, journeys: [j] }, loading: false, error: null, plannedAtWallMs: Date.now() });
  render(<I18nProvider><JourneyUI origin={origin} destination={destination} onBack={() => {}} /></I18nProvider>);
};

describe('Leave within / Leave by past 60 minutes (#279)', () => {
  it('60 minutes stays "Leave within 60 min"', () => {
    show(600, 660);
    expect(screen.getByText('60 min')).toBeTruthy();
    expect(screen.getByText(/Leave within/)).toBeTruthy();
  });

  it('61 minutes shows "Leave by 11:01" and no minutes', () => {
    show(600, 661);
    expect(screen.getByText('11:01')).toBeTruthy();
    expect(screen.getByText(/Leave by/)).toBeTruthy();
    expect(screen.queryByText(/Leave within/)).toBeNull();
    expect(screen.queryByText('61 min')).toBeNull();
  });

  it('"Leave by" is a deadline: it floors, 678.7 shows 11:18 not 11:19', () => {
    show(600, 678.7);
    expect(screen.getByText('11:18')).toBeTruthy();
  });

  it('the clock wraps after midnight: service-day minute 1455 is 00:15', () => {
    show(1380, 1455);
    expect(screen.getByText('00:15')).toBeTruthy();
  });

  it.each([['es', 'Sal antes de las'], ['ca', 'Ix abans de les']])('is translated in %s', (lang, text) => {
    show(600, 661, lang);
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  });
});
