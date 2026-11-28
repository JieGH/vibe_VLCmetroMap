import { useMemo } from 'react';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

/**
 * The planning seam: the journey UI asks for a plan here and nowhere else.
 * origin: Place or null (no fix yet). destination: Place.
 * @returns {{ plan: import('../../services/journeyPlanner/journeyShape').JourneyPlan|null, loading: boolean, error: Error|null }}
 */
export function useJourneyPlan(origin, destination) {
  return useMemo(() => {
    if (!origin || !destination) return { plan: null, loading: true, error: null };
    // step 2 wires planJourney here
    const plan = { ...SAMPLE_JOURNEY_PLAN, origin, destination };
    plan.journeys = plan.journeys.map((j) => ({
      ...j,
      legs: j.legs.map((leg, i) => {
        if (leg.type !== 'walk') return leg;
        return { ...leg, ...(i === 0 ? { from: origin } : {}), ...(i === j.legs.length - 1 ? { to: destination } : {}) };
      }),
    }));
    return { plan, loading: false, error: null };
  }, [origin, destination]);
}
