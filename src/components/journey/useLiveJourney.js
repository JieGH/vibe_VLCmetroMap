import { useEffect, useMemo, useRef, useState } from 'react';
import { getDistance } from '../../utils/geoUtils';
import { firstRide } from '../../services/journeyPlanner/journeyShape';
import { liveJourney, arrivalsKey, byArrival } from '../../services/journeyPlanner/liveJourney';
import { fetchLegArrivals } from '../../services/journeyPlanner/liveArrivals';
import { measuredPace } from '../../services/journeyPlanner/walkPace';
import { NEAR_STOP_M } from '../../services/journeyPlanner/tripProgress';

const TICK_MS = 10000;
const MAX_FIX_AGE_BRIDGE_MIN = 3;
// The EMT cache lifetime; Metro answers from the Arrival Memory (60 s) on its own. The services decide whether a
// call is a network request; this only paces how often the open journey UI asks.
export const REFRESH_MS = 20000;
const LIST_LIVE_COUNT = 3; // live for the first boarding stop of the top 3 Journeys

/** Stops to ask live arrivals for: the top 3 first boardings, plus the opened Journey's Transfer boardings (at most 2). */
const targetsOf = (plan, selectedId) => {
  if (!plan || plan.status !== 'ok') return [];
  const legs = new Map();
  const add = (leg) => legs.set(arrivalsKey(leg), leg);
  plan.journeys.slice(0, LIST_LIVE_COUNT).forEach((j) => { const r = firstRide(j); if (r) add(r); });
  const open = plan.journeys.find((j) => j.id === selectedId);
  if (open) open.legs.filter((l) => l.type === 'ride').slice(1, 3).forEach(add);
  return [...legs.values()];
};

/**
 * The live layer of the journey UI. Open only while the journey UI is mounted: closing it stops every refresh.
 * - "now" in the plan's service-day minutes (30 s tick, and on every fix);
 * - the position and measured walking pace from the live fix channel (every fix, not the 45 m anchor);
 * - live arrivals through the existing services, merged into each Journey by liveJourney;
 * - the departure the user is waiting at, locked once they are within NEAR_STOP_M of the boarding stop on a trip.
 * @param {object} p
 * @param {object|null} p.plan
 * @param {number|null} p.plannedAtWallMs
 * @param {{coordinates: [number, number]}|null} p.origin
 * @param {{get: Function, subscribe: Function}|null} p.fixChannel
 * @param {string|null} p.selectedId opened Journey
 * @param {string|null} p.tripId Journey on trip
 */
export function useLiveJourney({ plan, plannedAtWallMs, origin, fixChannel, selectedId, tripId }) {
  const [wall, setWall] = useState(Date.now);
  const [position, setPosition] = useState(null);
  const [fixAtMs, setFixAtMs] = useState(null); // wall time of the latest fix
  const [fixAccuracy, setFixAccuracy] = useState(null);
  const [paceMps, setPace] = useState(() => measuredPace([]));
  const [arrivals, setArrivals] = useState({});
  const [lock, setLock] = useState(null);
  const [choice, setChoice] = useState(null); // { journeyId, departMin, line, headsign }: the departure picked on the first Ride Leg
  const fixes = useRef([]);
  const fetchedAt = useRef({});
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  // Pace is kept per opened Journey, in memory only.
  useEffect(() => {
    fixes.current = [];
    setPace(measuredPace([])); // pace belongs to one opened Journey
    const take = (fix) => {
      if (!fix?.coordinates) return;
      // A heartbeat (same coordinates reference) refreshes the fix age only: it would break the steady run of the pace.
      if (fix.coordinates !== fixes.current.at(-1)?.coordinates) {
        fixes.current = [...fixes.current.slice(-30), { coordinates: fix.coordinates, at: fix.updatedAt ?? Date.now() }];
        setPace(measuredPace(fixes.current));
      }
      setPosition(fix.coordinates);
      setFixAtMs(fix.updatedAt ?? Date.now());
      setFixAccuracy(fix.accuracy ?? null);
      setWall(Date.now());
    };
    take(fixChannel?.get());
    return fixChannel ? fixChannel.subscribe(take) : undefined;
  }, [fixChannel, selectedId]);

  const base = plan ? plan.plannedAtMin : 0;
  const nowMin = plan ? base + Math.max(0, wall - (plannedAtWallMs ?? wall)) / 60000 : 0;
  // Capped: a short GPS gap is bridged at walking pace, but a phone that stops reporting while the user stands still
  // (no movement, no new fix) must not count as minutes walked.
  const originAgeMin = position && fixAtMs != null ? Math.min(MAX_FIX_AGE_BRIDGE_MIN, Math.max(0, wall - fixAtMs) / 60000) : 0;
  const here = position ?? origin?.coordinates ?? null;

  const targets = useMemo(() => targetsOf(plan, selectedId), [plan, selectedId]);
  useEffect(() => {
    if (!targets.length) return undefined;
    const toMin = (ms) => plan.plannedAtMin + (ms - (plannedAtWallMs ?? Date.now())) / 60000;
    const run = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      const due = targets.filter((leg) => now - (fetchedAt.current[arrivalsKey(leg)] ?? -Infinity) >= REFRESH_MS - 1000);
      due.forEach((leg) => { fetchedAt.current[arrivalsKey(leg)] = now; });
      const results = await Promise.all(due.map((leg) => fetchLegArrivals(leg, toMin).then((list) => [arrivalsKey(leg), list], () => null)));
      if (!alive.current) return; // closed meanwhile; a re-run for other targets keeps the answer, the stop is keyed
      const got = results.filter(Boolean);
      if (got.length) setArrivals((prev) => ({ ...prev, ...Object.fromEntries(got) }));
    };
    run();
    const id = setInterval(run, REFRESH_MS);
    return () => clearInterval(id);
  }, [targets, plan, plannedAtWallMs]);

  const originNow = useMemo(() => (here ? { ...origin, coordinates: here } : undefined), [origin, here]);
  const lockedMin = lock && lock.tripId === tripId ? lock.departMin : undefined;
  const journeys = useMemo(
    () => (plan ? byArrival(plan.journeys.map((j) => liveJourney(j, { nowMin, origin: originNow, paceMps, arrivals, lockedDepartMin: j.id === tripId ? lockedMin : undefined, lockedDepart: j.id === tripId ? lock : undefined, chosenDepartMin: choice?.journeyId === j.id ? choice.departMin : undefined, chosenDepart: choice?.journeyId === j.id ? choice : undefined, originAgeMin }))) : []),
    [plan, nowMin, originAgeMin, originNow, paceMps, arrivals, tripId, lockedMin, lock, choice],
  );

  useEffect(() => { setChoice(null); }, [plan]); // a new plan drops the choice
  const chooseDeparture = (journeyId, d) => setChoice({ journeyId, departMin: d.atMin, line: d.line, headsign: d.headsign });

  // The held departure belongs to one trip: ending it releases the hold.
  useEffect(() => { if (!tripId) setLock(null); }, [tripId]);

  // On a trip, at the boarding stop: hold the departure being waited for. A Live Journey cannot tell the user boarded.
  useEffect(() => {
    if (!tripId || lock?.tripId === tripId || !here) return;
    const ride = firstRide(journeys.find((j) => j.id === tripId) ?? { legs: [] });
    if (ride && getDistance(here, ride.from.coordinates) <= NEAR_STOP_M) setLock({ tripId, departMin: ride.departMin, line: ride.departLine, headsign: ride.departHeadsign });
  }, [tripId, lock, here, journeys]);

  return { journeys, chooseDeparture, nowMin, position: here, fixAtMs, fixAccuracy, wallMs: wall, paceMps, stale: journeys.some((j) => j.stale) };
}
