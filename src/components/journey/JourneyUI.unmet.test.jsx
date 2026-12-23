// @vitest-environment jsdom
// "No journey found" as an Unmet Need (#323, ADR-0029): once per search, with its reason, and never a place name.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import JourneyUI from './JourneyUI';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import * as planHook from './useJourneyPlan';
import { reportUsage } from '../../utils/telemetry';

vi.mock('../../utils/telemetry', () => ({ reportUsage: vi.fn(), reportRoute: vi.fn() }));

beforeEach(() => vi.mocked(reportUsage).mockClear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const place = (name, lng = -0.37) => ({ kind: 'station', name, coordinates: [lng, 39.47] });
const origin = { kind: 'user', name: 'Me', coordinates: [-0.34, 39.46] };
const plan = (patch, extra = {}) => vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, ...patch }, loading: false, error: null, ...extra });
const ui = (destination = place('Colón')) => <JourneyUI origin={origin} destination={destination} onBack={() => {}} />;
const needs = () => vi.mocked(reportUsage).mock.calls;

describe('unmet_need no_journey', () => {
  it.each([
    [undefined, 'no_journey'],
    [{ kind: 'regionalOnly' }, 'regional_only'],
    [{ kind: 'noStopNear', name: 'Genovés', metres: 6340 }, 'no_stop_near'],
  ])('goes out with the reason for %j: %s, and never the stop name', (reason, expected) => {
    plan({ status: 'noJourney', journeys: [], reason });
    render(ui());
    expect(needs()).toEqual([['unmet_need', { need: 'no_journey', reason: expected }]]);
    expect(JSON.stringify(needs())).not.toMatch(/Genov|Colón|6340|-0\.3/);
  });

  it('is sent once for one search, however often the plan renders or refreshes', () => {
    plan({ status: 'noJourney', journeys: [] });
    const { rerender } = render(ui());
    rerender(ui());
    plan({ status: 'noJourney', journeys: [], plannedAtMin: 600 }); // a refreshed plan, same empty answer
    rerender(ui());
    expect(needs()).toHaveLength(1);
  });

  it('is sent again for another destination', () => {
    plan({ status: 'noJourney', journeys: [] });
    const { rerender } = render(ui());
    rerender(ui(place('Xàtiva', -0.38)));
    expect(needs()).toHaveLength(2);
  });

  it('is not sent while planning, for a plan with journeys, nor for "no service now"', () => {
    plan({ status: 'noJourney', journeys: [] }, { loading: true });
    const { unmount } = render(ui());
    unmount();
    plan({});
    const second = render(ui());
    second.unmount();
    plan({ status: 'noServiceNow', journeys: [] });
    render(ui());
    expect(needs()).toEqual([]);
  });
});
