import { describe, it, expect } from 'vitest';
import { leaveWithin, formatClock, plannedDeparture } from './journeyShape';
import { SAMPLE_JOURNEY_PLAN } from './sampleJourneyPlan';

describe('journey shape', () => {
  it('formats service-day minutes, wrapping past midnight', () => {
    expect(formatClock(1080)).toBe('18:00');
    expect(formatClock(1445)).toBe('00:05');
  });

  it('never reports a negative "leave within"', () => {
    expect(leaveWithin({ leaveMin: 1086 }, 1080)).toBe(6);
    expect(leaveWithin({ leaveMin: 1086 }, 1090)).toBe(0);
  });

  it('keeps the sample plan internally consistent', () => {
    const { journeys, plannedAtMin } = SAMPLE_JOURNEY_PLAN;
    for (const j of journeys) {
      expect(j.totalMin).toBe(j.arriveMin - plannedAtMin);
      expect(j.legs.at(-1).to.id).toBe(SAMPLE_JOURNEY_PLAN.destination.id);
      const rides = j.legs.filter((l) => l.type === 'ride');
      expect(j.transfers).toBe(rides.length - 1);
      for (const r of rides) {
        expect(r.stopIds).toHaveLength(r.stopNames.length);
        expect(r.departures.some((d) => d.atMin === r.departMin)).toBe(true);
      }
      expect(j.leaveMin + j.legs[0].minutes).toBe(rides[0].departMin);
    }
  });

  it('finds the planned departure by atMin, Line and headsign, never another Line in the same minute', () => {
    const departures = [{ atMin: 10, line: '5', headsign: 'A' }, { atMin: 10, line: '7', headsign: 'B' }];
    expect(plannedDeparture({ departMin: 10, departLine: '7', departHeadsign: 'B', departures })).toBe(departures[1]);
    expect(plannedDeparture({ departMin: 10, departures })).toBeUndefined();
  });

  it('gives every sample Ride Leg a planned departure of its own', () => {
    for (const j of SAMPLE_JOURNEY_PLAN.journeys) {
      for (const r of j.legs.filter((l) => l.type === 'ride')) {
        expect(plannedDeparture(r)).toBeDefined();
        expect(r.departures.every((d) => d.line && d.headsign)).toBe(true);
      }
    }
  });
});
