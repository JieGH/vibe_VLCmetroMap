import { useEffect, useState } from 'react';
import { planJourney } from '../../services/journeyPlanner';

const keyOf = (p) => (p ? `${p.kind}|${p.id ?? ''}|${p.coordinates?.join(',')}` : '');

/**
 * The planning seam: the journey UI asks for a plan here and nowhere else.
 * origin: Place or null (no fix yet). destination: Place.
 * Re-plans when the origin coordinates or the destination change; a stale result never lands.
 * plannedAtWallMs is the wall clock when the plan resolved, so the UI can derive "now" in service-day minutes.
 * @returns {{ plan: import('../../services/journeyPlanner/journeyShape').JourneyPlan|null, plannedAtWallMs: number|null, loading: boolean, error: Error|null }}
 */
export function useJourneyPlan(origin, destination) {
  const key = origin && destination ? `${keyOf(origin)}>${keyOf(destination)}` : '';
  const [state, setState] = useState({ key: '', plan: null, plannedAtWallMs: null, error: null });

  useEffect(() => {
    if (!key) return undefined;
    let stale = false;
    planJourney(origin, destination)
      .then((plan) => { if (!stale) setState({ key, plan, plannedAtWallMs: Date.now(), error: null }); })
      .catch((error) => { if (!stale) setState({ key, plan: null, plannedAtWallMs: null, error }); });
    return () => { stale = true; };
    // key stands for the coordinates and destination; the objects themselves change identity every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const current = state.key === key && key !== '';
  return {
    plan: current ? state.plan : null,
    plannedAtWallMs: current ? state.plannedAtWallMs : null,
    error: current ? state.error : null,
    loading: !current || (!state.plan && !state.error),
  };
}
