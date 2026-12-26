import { useEffect, useMemo, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { createJourneyFollow, shouldFitJourney, FOLLOW_START_EVENTS } from '../../utils/journeyFollow';
import { useJourneyRoutes } from './useJourneyRoutes';
import { useBusMarker } from './useBusMarker';
import { useRenfeMarker } from './useRenfeMarker';
import { useRouteReveal, legShapeKey, drawLayers, redrawLayers } from './useRouteReveal';
import { createJourneyMarkers, syncLiveFix, fitJourneyFrame, frameInPaddedView, removeJourneyOverlay } from '../../utils/journeyMapLayers';

/**
 * Draws the Journey Overlay on the map for `overlay` ({journey, view, step, position} from JourneyUI) and
 * frames it. `overlay` null removes everything. The map is a ref because MapView builds it asynchronously.
 * On trip a hand gesture pauses re-framing; `recenterTick` changing (the locate button) frames the step again and resumes.
 * The first detail view of a Journey plays the Route reveal (useRouteReveal); until it ends only the reveal draws the layers.
 */
export function useJourneyMapOverlay(mapRef, overlay, recenterTick = 0) {
  // The live Journey is a new object every clock tick; its shape only changes with its legs or the chosen Line.
  const live = overlay?.journey ?? null;
  const shapeKey = live && JSON.stringify([live.id, live.legs.map(legShapeKey)]);
  const journey = useMemo(() => live, [shapeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = overlay?.view;
  const position = overlay?.position ?? null;
  const legIndex = overlay?.step?.legIndex;
  const kind = overlay?.step?.kind;
  const sheetSize = overlay?.sheetSize ?? 'medium';
  const { routes, shapeJobs } = useJourneyRoutes(journey, position, view === 'trip' ? { legIndex, kind } : null); // arrived: a trip with no step left
  // The Destination plus the Origin as first seen for this Journey id: a re-plan from a moved fix changes the first Leg's start, not this.
  const destinationKey = journey?.legs.at(-1).to.coordinates.join();
  const originKey = useMemo(() => journey?.legs[0].from.coordinates.join(), [destinationKey, journey?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const placesKey = journey ? `${originKey}>${destinationKey}` : null;

  // Position only shapes the frame, so a live fix must not rebuild this. The frame is rebuilt at fit time, below.
  /* eslint-disable react-hooks/exhaustive-deps */
  const built = useMemo(
    () => (journey ? buildJourneyOverlay({ journey, view, step: legIndex === undefined ? null : { legIndex, kind }, position }, routes) : null),
    [journey, view, legIndex, kind, routes],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  const builtRef = useRef(built);
  useEffect(() => { builtRef.current = built; }, [built]);
  // The frame for a fit: built from the position at that moment, not the one memoised at the last step change.
  const latest = useRef({});
  latest.current = { journey, view, legIndex, kind, position, routes, sheetSize };
  // On trip Walk and Board the frame takes the bus in too: the approach of the dot the marker draws (#192).
  const camera = useRef({ approach: null, targetId: null, onDot: null });
  const consumed = useRef(new Set()); // (journey, step, bus) whose first dot has been framed or skipped
  const stepKey = (targetId) => `${latest.current.journey?.id}|${latest.current.legIndex}|${latest.current.kind}|${targetId}`;
  const withBus = (frame, l) => (l.view === 'trip' && (l.kind === 'walk' || l.kind === 'board') && camera.current.approach ? [...frame, ...camera.current.approach] : frame);
  const frameNow = () => {
    const l = latest.current;
    if (!l.journey) return builtRef.current?.frame;
    return withBus(buildJourneyOverlay({ journey: l.journey, view: l.view, step: l.legIndex === undefined ? null : { legIndex: l.legIndex, kind: l.kind }, position: l.position }, l.routes).frame, l);
  };

  const active = Boolean(journey);
  const follow = useMemo(createJourneyFollow, []);
  const { rv, refit } = useRouteReveal({ mapRef, journey, view, placesKey, routes, shapeJobs, follow, latest, frameNow, builtRef });

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !built) return undefined;
    const redraw = () => redrawLayers(rv.current, map); // a theme flip replaces the style and its layers
    if (rv.current.mode !== 'flow') drawLayers(rv.current, map, built);
    map.on('style.load', redraw);
    const markers = createJourneyMarkers(map, built);
    // Screen position and collisions only: no camera move, no rebuild on a live fix.
    const place = () => markers.place({ view, step: legIndex === undefined ? null : { legIndex, kind }, sheetSize });
    place();
    map.on('zoomend', place);
    map.on('moveend', place);
    return () => { map.off('style.load', redraw); map.off('zoomend', place); map.off('moveend', place); markers.remove(); };
  }, [mapRef, built, sheetSize]); // eslint-disable-line react-hooks/exhaustive-deps -- legIndex, kind and view rebuild `built`

  // The bus the Journey waits for (#192). Its own layers sit under the Journey's, so it runs after them; during the reveal only the reveal draws.
  useBusMarker(mapRef, overlay, rv, undefined, camera);
  useRenfeMarker(mapRef, overlay); // the Renfe train waited for (#238), off with ?renfeRoute=0
  // The dot first appears: one more fit, unless the frame is already clear of the sheet, the user is panning (then it is only
  // counted, and the locate button frames the bus), or the reveal runs. Later ticks, sources and GPS jumps never get here.
  camera.current.onDot = (targetId) => {
    const map = mapRef.current;
    const l = latest.current;
    if (!map || l.view !== 'trip' || (l.kind !== 'walk' && l.kind !== 'board') || rv.current.busy || consumed.current.has(stepKey(targetId))) return;
    consumed.current.add(stepKey(targetId));
    if (follow.isPaused()) return;
    const frame = frameNow();
    if (!frameInPaddedView(map, frame, { sheetSize: l.sheetSize })) fitJourneyFrame(map, frame, { view: 'trip', sheetSize: l.sheetSize });
  };

  const fix = useRef(null);
  useEffect(() => {
    const map = mapRef.current;
    if (map && active) fix.current = syncLiveFix(map, fix.current, position);
  }, [mapRef, active, position]);

  const seen = useRef({});
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    return () => {
      fix.current?.remove(); fix.current = null;
      removeJourneyOverlay(map); follow.resume(); seen.current = {};
    };
  }, [mapRef, active, follow]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    FOLLOW_START_EVENTS.forEach((name) => map.on(name, follow.gate.onUserStart));
    map.on('moveend', follow.gate.onMoveEnd);
    return () => {
      FOLLOW_START_EVENTS.forEach((name) => map.off(name, follow.gate.onUserStart));
      map.off('moveend', follow.gate.onMoveEnd);
    };
  }, [mapRef, active, follow]);

  const lastTick = useRef(recenterTick);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    // A new view or Journey always follows again; a step change or new route does not undo a gesture.
    const recenter = lastTick.current !== recenterTick;
    lastTick.current = recenterTick;
    if (recenter || seen.current.view !== view || seen.current.id !== journey?.id) follow.resume();
    if (seen.current.view !== view) consumed.current.clear(); // a new trip frames its bus again
    seen.current = { view, id: journey?.id };
    // The reveal made the first detail fit (200 ms); every later fit, a sheet resize or recenter during it too, is ours.
    const owned = rv.current.fitOwned && view === 'detail';
    rv.current.fitOwned = false;
    // One fit per view or step, padded for the sheet's target height, so the camera moves once.
    if (!owned && shouldFitJourney({ view, paused: follow.isPaused() })) {
      fitJourneyFrame(map, frameNow(), { view, sheetSize });
      if (camera.current.approach && view === 'trip') consumed.current.add(stepKey(camera.current.targetId)); // this fit took the bus in
    }
    return undefined;
  }, [mapRef, active, journey?.id, placesKey, view, legIndex, kind, sheetSize, recenterTick, follow]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  // Turning the phone: frame the journey again if it ran off screen (the user too, on a trip), once the panel has its new place.
  // Only when the width changes: a keyboard or a browser bar changes the height, and must not move a map the user has panned.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    let timer = 0;
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      clearTimeout(timer);
      timer = setTimeout(() => { if (rv.current.busy) rv.current.heldRoute = true; else refit(); }, 300);
    };
    map.on('resize', onResize);
    return () => { clearTimeout(timer); map.off('resize', onResize); };
  }, [mapRef, active]); // eslint-disable-line react-hooks/exhaustive-deps -- refit only reads refs

  useEffect(() => {
    if (!active || !routes.size) return;
    if (rv.current.busy) rv.current.heldRoute = true; else refit();
  }, [routes.size]); // eslint-disable-line react-hooks/exhaustive-deps -- only a newly resolved route
}
