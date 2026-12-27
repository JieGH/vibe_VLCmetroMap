import { useEffect, useMemo, useRef, useState } from 'react';
import { firstRide } from '../../services/journeyPlanner/journeyShape';
import { liveJourneys, arrivalsKey, holdOf } from '../../services/journeyPlanner/liveJourney';
import { fetchLegArrivals } from '../../services/journeyPlanner/liveArrivals';
import { measuredPace } from '../../services/journeyPlanner/walkPace';
import { INITIAL_TRIP, advanceTrip, tripOf, tripView } from '../../services/journeyPlanner/tripProgress';
import { warmRenfeTrack, renfeKey } from '../../services/journeyPlanner/journeyOverlay';
import { isRenfe } from '../../services/journeyPlanner/legMode';

const NO_ROWS = {};
const TICK_MS = 10000;
const MAX_FIX_AGE_BRIDGE_MIN = 3;
// The EMT cache lifetime; the services decide what hits the network, this only paces the asks.
export const REFRESH_MS = 20000;
const LIST_LIVE_COUNT = 3; // live for the first boarding stop of the top 3 Journeys

/** Stops to ask live arrivals for: the top 3 first boardings, plus the opened Journey's own first boarding and its Transfer boardings (at most 3 Rides). */
export const targetsOf = (plan, selectedId) => {
  if (!plan || plan.status !== 'ok') return [];
  const legs = new Map();
  const add = (leg) => legs.set(arrivalsKey(leg), leg);
  plan.journeys.slice(0, LIST_LIVE_COUNT).forEach((j) => { const r = firstRide(j); if (r) add(r); });
  const open = plan.journeys.find((j) => j.id === selectedId);
  if (open) open.legs.filter((l) => l.type === 'ride').slice(0, 3).forEach(add);
  return [...legs.values()];
};

/** The preview hold of the opened Journey (not on trip): valid only for this plan and this Journey, so another Journey or a re-plan starts afresh. */
export const activePreviewHold = (state, plan, selectedId, tripId) => (state && state.plan === plan && state.journeyId === selectedId && selectedId !== tripId ? state.hold : undefined);
const sameHold = (a, b) => a?.departMin === b?.departMin && a?.seenMs === b?.seenMs && a?.line === b?.line && a?.headsign === b?.headsign && (a?.siblings ?? []).join() === (b?.siblings ?? []).join();

/**
 * The live layer of the journey UI. Open only while the journey UI is mounted: closing it stops every refresh.
 * - "now" in the plan's service-day minutes (10 s tick, and on every fix);
 * - the position and measured walking pace from the live fix channel (every fix, not the 45 m anchor);
 * - live arrivals through the existing services, merged into each Journey by liveJourney;
 * - the trip's progress (tripProgress): where the user is, from the fixes and the clock; one state per trip, advanced on every fix and tick;
 * - the departure the user is waiting at, locked while the trip is on that Leg's Board step.
 * @param {object} p
 * @param {object|null} p.plan
 * @param {number|null} p.plannedAtWallMs
 * @param {{coordinates: [number, number]}|null} p.origin
 * @param {{get: Function, subscribe: Function}|null} p.fixChannel
 * @param {string|null} p.selectedId opened Journey
 * @param {string|null} p.tripId Journey on trip
 * @param {object|null} [p.initialChoice] The departure choice of a restored trip, kept for the plan it was made in
 */
export function useLiveJourney({ plan, plannedAtWallMs, origin, fixChannel, selectedId, tripId, initialChoice = null }) {
  const [wall, setWall] = useState(Date.now);
  const [position, setPosition] = useState(null);
  const [fixAtMs, setFixAtMs] = useState(null); // wall time of the latest fix
  const [fixAccuracy, setFixAccuracy] = useState(null);
  const [paceMps, setPace] = useState(() => measuredPace([]));
  const [live, setLive] = useState({ day: null, rows: {} }); // the stops' live rows, with the Service Day whose minutes they are in
  const arrivals = live.day === plan?.serviceDate ? live.rows : NO_ROWS; // a re-plan to another day starts afresh (#332)
  const [trip, setTrip] = useState(null); // { tripId, s }: the trip state of tripProgress
  const [preview, setPreview] = useState(null); // { plan, journeyId, hold }: the departure the opened Journey showed last (preview only)
  const [choice, setChoice] = useState(initialChoice); // { journeyId, departMin, line, headsign }: the departure picked on the first Ride Leg (a restored trip starts with its own, #437)
  const fixes = useRef([]);
  const fetchedAt = useRef({});
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    // No tick while hidden: GPS is paused then, so the clock alone must not move the trip; the first tick back shows the gap.
    const tick = () => { if (!document.hidden) setWall(Date.now()); };
    const id = setInterval(tick, TICK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);

  // Pace is kept per opened Journey, in memory only.
  useEffect(() => {
    fixes.current = [];
    setPace(measuredPace([]));
    const take = (fix) => {
      if (!fix?.coordinates) return;
      // A heartbeat (same coordinates) only refreshes the fix age: it would break the pace.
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
  // Capped: a short GPS gap counts as walking, but a phone that stops reporting while the user stands still must not.
  const originAgeMin = position && fixAtMs != null ? Math.min(MAX_FIX_AGE_BRIDGE_MIN, Math.max(0, wall - fixAtMs) / 60000) : 0;
  const here = position ?? origin?.coordinates ?? null;

  const targets = useMemo(() => targetsOf(plan, selectedId), [plan, selectedId]);
  useEffect(() => {
    if (!targets.length) return undefined;
    const toMin = (ms) => plan.plannedAtMin + (ms - (plannedAtWallMs ?? Date.now())) / 60000;
    const run = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      const day = plan.serviceDate;
      const stamp = (leg) => `${day}|${arrivalsKey(leg)}`; // another Service Day is another answer
      const due = targets.filter((leg) => now - (fetchedAt.current[stamp(leg)] ?? -Infinity) >= REFRESH_MS - 1000);
      due.forEach((leg) => { fetchedAt.current[stamp(leg)] = now; });
      const results = await Promise.all(due.map((leg) => fetchLegArrivals(leg, toMin).then((list) => [arrivalsKey(leg), list], () => null)));
      if (!alive.current) return; // closed meanwhile; a re-run for other targets keeps the answer, the stop is keyed
      const got = results.filter(Boolean);
      // A late answer for the day before must not replace the new day's rows.
      if (got.length) setLive((prev) => (prev.day > day ? prev : { day, rows: { ...(prev.day === day ? prev.rows : NO_ROWS), ...Object.fromEntries(got) } }));
    };
    run();
    const id = setInterval(run, REFRESH_MS);
    return () => clearInterval(id);
  }, [targets, plan, plannedAtWallMs]);

  const originNow = useMemo(() => (here ? { ...origin, coordinates: here, accuracy: position ? fixAccuracy : null } : undefined), [origin, here, position, fixAccuracy]);
  const tripState = trip?.tripId === tripId ? trip.s : INITIAL_TRIP;
  const locked = tripState.held ?? undefined; // the departure waited for at the Board step
  const journeys = useMemo(
    () => (plan ? liveJourneys(plan, (j) => ({ nowMin, origin: originNow, paceMps, arrivals, locked: j.id === tripId ? locked : undefined, previewHold: j.id === selectedId ? activePreviewHold(preview, plan, selectedId, tripId) : undefined, chosen: choice?.journeyId === j.id ? choice : undefined, originAgeMin, trip: j.id === tripId ? tripOf(tripState, j) : undefined })) : []),
    [plan, nowMin, originAgeMin, originNow, paceMps, arrivals, tripId, locked, choice, tripState, preview, selectedId],
  );
  const tripJourney = tripId ? journeys.find((j) => j.id === tripId) : undefined;

  // The opened Journey's departure is remembered between answers (preview only): the next render keeps that bus while it can be caught.
  useEffect(() => {
    const open = selectedId && selectedId !== tripId ? journeys.find((j) => j.id === selectedId) : null;
    const leg = open?.legs.find((l) => l.type === 'ride');
    const hold = leg ? holdOf(leg) : null;
    setPreview((prev) => {
      if (!hold) return prev && (prev.plan !== plan || prev.journeyId !== selectedId || prev.hold) ? null : prev;
      return prev && prev.plan === plan && prev.journeyId === selectedId && sameHold(prev.hold, hold) ? prev : { plan, journeyId: selectedId, hold };
    });
  }, [journeys, plan, selectedId, tripId]);

  // A Renfe leg's progress follows its shapes.json track, loaded lazily: warm it for the trip (the map may not run), then advance again.
  const [trackTick, setTrackTick] = useState(0);
  const rideLegs = tripJourney?.legs.filter((l) => l.type === 'ride' && isRenfe(l.mode)) ?? [];
  const warmKey = tripId && rideLegs.map(renfeKey).join(';');
  useEffect(() => {
    if (!warmKey) return;
    let live = true;
    Promise.all(rideLegs.map(warmRenfeTrack)).then(() => { if (live) setTrackTick((n) => n + 1); });
    return () => { live = false; };
  }, [tripId, warmKey]); // eslint-disable-line react-hooks/exhaustive-deps -- rideLegs is derived from warmKey

  // Advance the trip on every fix and tick; the reducer returns the same state when nothing changed, so this settles.
  useEffect(() => {
    const fix = { position: here, accuracy: fixAccuracy, fixAtMs };
    setTrip((prev) => {
      if (!tripJourney) return prev ? null : prev; // no trip: forget its state
      const base = prev?.tripId === tripId ? prev.s : INITIAL_TRIP;
      const s = advanceTrip(base, tripJourney, { nowMin, wallMs: wall, fix });
      return prev?.tripId === tripId && s === base ? prev : { tripId, s };
    });
  }, [tripId, tripJourney, nowMin, wall, here, fixAccuracy, fixAtMs, trackTick]);
  const progress = useMemo(() => (tripJourney ? tripView(tripState, tripJourney) : null), [tripState, tripJourney]);

  const choicePlan = useRef(plan);
  useEffect(() => { if (choicePlan.current !== plan) { choicePlan.current = plan; setChoice(null); } }, [plan]); // a new plan drops the choice
  const chooseDeparture = (journeyId, d) => setChoice({ journeyId, departMin: d.atMin, line: d.line, headsign: d.headsign });

  const choiceKey = choice ? `${choice.journeyId}|${choice.departMin}|${choice.line}|${choice.headsign}` : null; // the bus marker's: another choice, another bus
  return { journeys, progress, chooseDeparture, choice, choiceKey, nowMin, position: here, fixAtMs, fixAccuracy, wallMs: wall, paceMps, stale: journeys.some((j) => j.stale) };
}
