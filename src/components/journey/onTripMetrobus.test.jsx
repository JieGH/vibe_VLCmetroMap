// @vitest-environment jsdom
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import OnTrip from './OnTrip';
import { Badges, DepartureLine } from './journeyParts';
import { tripView, INITIAL_TRIP } from '../../services/journeyPlanner/tripProgress';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import { FONT_SIZE_CONFIG } from '../../utils/fontSize';

afterEach(() => { cleanup(); document.documentElement.style.removeProperty('--font-scale'); });

const bus = SAMPLE_JOURNEY_PLAN.journeys[1];
const asMetrobus = (j) => ({ ...j, legs: j.legs.map((l) => (l.type === 'ride' ? { ...l, mode: 'metrobus' } : l)) });
const show = (journey, cur) => render(
  <OnTrip journey={journey} progress={tripView({ ...INITIAL_TRIP, cur }, journey)} nowMin={journey.legs[0].departMin ?? 0} destinationName="UPV" onBack={() => {}} onEnd={() => {}} />,
);

describe('On trip with a MetroBus Ride Leg (#208)', () => {
  it('draws its stop list in MetroBus yellow, an EMT one in red', () => {
    const { container, unmount } = show(asMetrobus(bus), 2);
    const line = container.querySelector('[data-testid="stop-list"] > div > div');
    expect(line.style.background).toBe('rgb(255, 170, 0)');
    unmount();
    const emt = show(bus, 2).container.querySelector('[data-testid="stop-list"] > div > div');
    expect(emt.style.background).toBe('rgb(214, 40, 40)');
  });

  it('shows the board row badge in yellow', () => {
    const { container } = show(asMetrobus(bus), 1);
    expect(container.querySelector('.bus-badge').style.background).toBe('rgb(255, 170, 0)');
  });

  it('a Shared Stop endpoint on an EMT Ride Leg keeps the EmtMark', () => {
    const ride = bus.legs[1];
    const shared = { ...bus, legs: [ride, bus.legs[2]] }; // the stop is also a MetroBus stop, but this Leg is EMT
    show(shared, 0);
    const mark = screen.getByTestId('board-stop').innerHTML;
    expect(mark).toMatch(/214, 40, 40/);
    expect(mark).not.toMatch(/255, ?170, ?0|#FFAA00/i);
  });
});

describe('MetroBus rows at the largest font size (#208)', () => {
  it('render with the same structure as the EMT rows: nothing new that scales', () => {
    document.documentElement.style.setProperty('--font-scale', String(FONT_SIZE_CONFIG.xxlarge.scale));
    const shape = (leg) => {
      const { container, unmount } = render(<><Badges leg={leg} /><DepartureLine leg={leg} d={{ line: leg.lines[0], atMin: 600 }} nowMin={590} state="next" /></>);
      const html = container.innerHTML.replace(/background: [^;"]+;?|color: [^;"]+;?/g, '').replace(/>[^<]*</g, '><');
      unmount();
      return html;
    };
    expect(shape({ mode: 'metrobus', lines: ['150'], headsign: 'Torrent' })).toBe(shape({ mode: 'bus', lines: ['150'], headsign: 'Torrent' }));
  });
});
