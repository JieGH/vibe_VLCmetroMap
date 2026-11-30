import { useEffect, useRef, useState } from 'react';
import { resolveLegShape } from '../../services/journeyPlanner/journeyOverlay';
import { nearestPointOnPath } from '../../utils/geoUtils';

export const OFF_ROUTE_M = 30;
const EMPTY = new Map();

/** Metres from a point to the nearest spot on a polyline (Infinity when there is no line). */
export const distanceToPolylineM = (coords, point) => nearestPointOnPath(coords, point)?.distance ?? Infinity;

/**
 * `routes`: street / track coords per Leg of a Journey, as a Map legIndex -> coords (a Leg with no shape is absent).
 * The first Walk Leg is re-routed from the live fix only when the fix leaves the drawn route, never on every fix,
 * and on a trip only while `step` is that walk (past it the user is on the bus, not walking back to the start).
 * `shapeJobs` (a ref) holds one promise per Leg of the current journey that resolves with its coords or null, so a second reader never fetches again.
 */
export function useJourneyRoutes(journey, position, step = null) {
  // Keyed by journey so a new journey never shows the old one's routes while its own resolve.
  const [state, setState] = useState({ journey: null, map: new Map() });
  const routes = state.journey === journey ? state.map : EMPTY;
  const put = (j, i, coords) => setState((s) => ({ journey: j, map: new Map(s.journey === j ? s.map : []).set(i, coords) }));
  const rerouting = useRef(false);
  const shapeJobs = useRef([]);
  const alive = useRef(0); // bumps on every journey change, so a stale result is dropped

  useEffect(() => {
    const token = ++alive.current;
    rerouting.current = false;
    const jobs = (journey?.legs ?? []).map((leg, i) => resolveLegShape(leg).catch(() => null).then((coords) => {
      if (token === alive.current && coords) put(journey, i, coords);
      return coords;
    }));
    shapeJobs.current = jobs;
    return () => { alive.current += 1; };
  }, [journey]);

  const walkIndex = journey?.legs[0]?.type === 'walk' && (!step || (step.legIndex === 0 && step.kind === 'walk')) ? 0 : -1;
  useEffect(() => {
    if (walkIndex < 0 || !position || rerouting.current) return;
    const leg = journey.legs[0];
    const drawn = routes.get(0) ?? [leg.from.coordinates, leg.to.coordinates];
    if (distanceToPolylineM(drawn, position) <= OFF_ROUTE_M) return;
    rerouting.current = true;
    const token = alive.current;
    resolveLegShape(leg, { from: position }).then((coords) => {
      if (token !== alive.current) return;
      rerouting.current = false;
      // No street route from here: draw the straight line from the fix, which also ends the off-route state.
      put(journey, 0, coords ?? [position, leg.to.coordinates]);
    });
  }, [journey, position, routes, walkIndex]);

  return { routes, shapeJobs };
}
