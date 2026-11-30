import { useEffect, useMemo, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { createJourneyFollow, shouldFitJourney, FOLLOW_START_EVENTS } from '../../utils/journeyFollow';
import { useJourneyRoutes } from './useJourneyRoutes';
import { useBusMarker } from './useBusMarker';
import { useRouteReveal, legShapeKey, drawLayers, redrawLayers } from './useRouteReveal';
import { createJourneyMarkers, syncLiveFix, fitJourneyFrame, removeJourneyOverlay } from '../../utils/journeyMapLayers';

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
  const frameNow = () => {
    const l = latest.current;
    if (!l.journey) return builtRef.current?.frame;
    return buildJourneyOverlay({ journey: l.journey, view: l.view, step: l.legIndex === undefined ? null : { legIndex: l.legIndex, kind: l.kind }, position: l.position }, l.routes).frame;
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
  useBusMarker(mapRef, overlay, rv);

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
    seen.current = { view, id: journey?.id };
    // The reveal made the first detail fit (200 ms); every later fit, a sheet resize or recenter during it too, is ours.
    const owned = rv.current.fitOwned && view === 'detail';
    rv.current.fitOwned = false;
    // One fit per view or step, padded for the sheet's target height, so the camera moves once.
    if (!owned && shouldFitJourney({ view, paused: follow.isPaused() })) fitJourneyFrame(map, frameNow(), { view, sheetSize });
    return undefined;
  }, [mapRef, active, journey?.id, placesKey, view, legIndex, kind, sheetSize, recenterTick, follow]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  useEffect(() => {
    if (!active || !routes.size) return;
    if (rv.current.busy) rv.current.heldRoute = true; else refit();
  }, [routes.size]); // eslint-disable-line react-hooks/exhaustive-deps -- only a newly resolved route
}
