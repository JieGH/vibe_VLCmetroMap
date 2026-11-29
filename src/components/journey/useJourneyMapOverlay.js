import { useEffect, useMemo, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { plannedDeparture } from '../../services/journeyPlanner/journeyShape';
import { createJourneyFollow, shouldFitJourney, FOLLOW_START_EVENTS } from '../../utils/journeyFollow';
import { useJourneyRoutes } from './useJourneyRoutes';
import {
  frameInView, setJourneyData, setNetworkHidden, createJourneyLabelMarker, placeJourneyLabels, syncLiveFix, fitJourneyFrame, removeJourneyOverlay,
} from '../../utils/journeyMapLayers';

/**
 * Draws the Journey Overlay on the map for `overlay` ({journey, view, step, position} from JourneyUI) and
 * frames it. `overlay` null removes everything. The map is a ref because MapView builds it asynchronously.
 * On trip a hand gesture pauses re-framing; `recenterTick` changing (the locate button) frames the step again and resumes.
 */
export function useJourneyMapOverlay(mapRef, overlay, recenterTick = 0) {
  // The live Journey is a new object every clock tick; its shape only changes with its legs or the chosen Line.
  const live = overlay?.journey ?? null;
  const shapeKey = live && JSON.stringify([live.id, live.legs.map((l) => [l.type, l.lines, (l.type === 'ride' ? plannedDeparture(l)?.line : null), l.from.coordinates, l.to.coordinates, l.stopIds?.length])]);
  const journey = useMemo(() => live, [shapeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = overlay?.view;
  const position = overlay?.position ?? null;
  const legIndex = overlay?.step?.legIndex;
  const kind = overlay?.step?.kind;
  const sheetSize = overlay?.sheetSize ?? 'medium';
  const routes = useJourneyRoutes(journey, position);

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
  latest.current = { journey, view, legIndex, kind, position, routes };
  const frameNow = () => {
    const l = latest.current;
    if (!l.journey) return builtRef.current?.frame;
    return buildJourneyOverlay({ journey: l.journey, view: l.view, step: l.legIndex === undefined ? null : { legIndex: l.legIndex, kind: l.kind }, position: l.position }, l.routes).frame;
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !built) return undefined;
    const draw = () => {
      setNetworkHidden(map, true);
      setJourneyData(map, built);
    };
    draw();
    map.on('style.load', draw); // a theme flip replaces the style and its layers
    const markers = built.labels.map((l) => createJourneyLabelMarker(map, l));
    // Screen position and collisions only: no camera move, no rebuild on a live fix.
    const place = () => placeJourneyLabels(map, markers, built.labels, { step: legIndex === undefined ? null : { legIndex, kind }, sheetSize });
    place();
    map.on('zoomend', place);
    map.on('moveend', place);
    return () => { map.off('style.load', draw); map.off('zoomend', place); map.off('moveend', place); markers.forEach((m) => m.remove()); };
  }, [mapRef, built, sheetSize]); // eslint-disable-line react-hooks/exhaustive-deps -- legIndex and kind rebuild `built`

  const active = Boolean(journey);
  const fix = useRef(null);
  useEffect(() => {
    const map = mapRef.current;
    if (map && active) fix.current = syncLiveFix(map, fix.current, position);
  }, [mapRef, active, position]);

  const follow = useMemo(createJourneyFollow, []);
  const seen = useRef({});
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    return () => { fix.current?.remove(); fix.current = null; removeJourneyOverlay(map); follow.resume(); seen.current = {}; };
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
    // One fit per view or step, padded for the sheet's target height, so the camera moves once.
    if (shouldFitJourney({ view, paused: follow.isPaused() })) fitJourneyFrame(map, frameNow(), { view, sheetSize });
    return undefined;
  }, [mapRef, active, journey?.id, view, legIndex, kind, sheetSize, recenterTick, follow]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  // A route that resolves later (a street walk detour) refits only if it runs off screen.
  useEffect(() => {
    const map = mapRef.current;
    const frame = frameNow();
    if (!map || !active || !routes.size || frameInView(map, frame)) return;
    if (shouldFitJourney({ view, paused: follow.isPaused() })) fitJourneyFrame(map, frame, { view, sheetSize });
  }, [routes.size]); // eslint-disable-line react-hooks/exhaustive-deps -- only a newly resolved route
}
