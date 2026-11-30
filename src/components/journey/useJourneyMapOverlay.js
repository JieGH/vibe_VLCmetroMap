import { useEffect, useMemo, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { plannedDeparture } from '../../services/journeyPlanner/journeyShape';
import { createJourneyFollow, shouldFitJourney, FOLLOW_START_EVENTS } from '../../utils/journeyFollow';
import { useJourneyRoutes } from './useJourneyRoutes';
import { createRevealFlow } from '../../utils/routeReveal/revealFlow';
import { createRouteReveal } from '../../utils/routeReveal/routeReveal';
import { layersRendered } from '../../utils/routeReveal/layersRendered';
import {
  frameInView, setJourneyData, setNetworkHidden, createJourneyMarkers, syncLiveFix, fitJourneyFrame, removeJourneyOverlay,
} from '../../utils/journeyMapLayers';

const REVEAL_MS = 300;
const ZOOM_MS = 150;
const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';
const reducedMotion = () => { try { return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };

/**
 * Draws the Journey Overlay on the map for `overlay` ({journey, view, step, position} from JourneyUI) and
 * frames it. `overlay` null removes everything. The map is a ref because MapView builds it asynchronously.
 * On trip a hand gesture pauses re-framing; `recenterTick` changing (the locate button) frames the step again and resumes.
 * The first detail view of a trip plays the route reveal (utils/routeReveal); until it ends only the flow draws the layers.
 * Any failure of the reveal falls back to the plain drawing.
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
  const settled = useRef(null); // the routes hook's per-Leg shape promises, so the reveal never fetches a shape twice
  const routes = useJourneyRoutes(journey, position, settled);
  // Destination plus planned Origin: a live fix never changes it, and all walk-only Journeys share the id 'w'.
  const tripKey = journey ? `${journey.legs[0].from.coordinates}>${journey.legs.at(-1).to.coordinates}` : null;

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

  // ---- route reveal: the flow draws the layers of a first detail view; everything else draws directly ----
  const flowRef = useRef(null); // { map, flow, waits, cam } of the current map
  const mode = useRef('direct'); // 'flow' while the reveal flow owns the layers
  const drawn = useRef(null); // the layer data last put on the map, redrawn on style.load
  const flowKey = useRef(null); // key the flow last opened
  const played = useRef(null); // key whose reveal was cut short by On trip: back to detail does not replay
  const fitOwned = useRef(false); // the flow made the first detail fit
  const busy = useRef(false); // the reveal is still running
  const opened = useRef(null); // the journey object the flow was opened (or last updated) with

  const getFlow = (map) => {
    if (flowRef.current?.map === map) return flowRef.current.flow;
    flowRef.current?.flow.destroy();
    flowRef.current = null;
    try {
      const waits = new Set(); const cam = { stop: null };
      const flow = createRevealFlow({
        map,
        zoomMs: ZOOM_MS,
        makeReveal: (onHandover) => createRouteReveal(map, { durationMs: REVEAL_MS, isDark, onHandover }),
        resolveShape: (leg, i) => settled.current?.[i] ?? null,
        build: (j, shapes) => buildJourneyOverlay({ journey: j, view: 'detail', step: null, position: null }, shapes),
        putLayers: (data) => {
          drawn.current = data;
          setNetworkHidden(map, true);
          setJourneyData(map, data);
          return layersRendered(map, waits);
        },
        fitCamera: (frame, ms) => new Promise((resolve) => {
          const done = () => { clearTimeout(timer); map.off('moveend', done); cam.stop = null; resolve(); };
          const timer = setTimeout(done, ms + 900); // no moveend when the camera is already there
          cam.stop = done;
          map.on('moveend', done);
          try { fitJourneyFrame(map, frame, { view: 'detail', sheetSize: latest.current.sheetSize, duration: ms }); } catch { done(); }
        }),
      });
      flowRef.current = { map, flow, waits, cam };
      return flow;
    } catch { return null; }
  };
  const stopFlow = () => { const f = flowRef.current; f?.flow.close(); f?.cam.stop?.(); f?.waits.forEach((stop) => stop()); busy.current = false; };

  // A late route refits only if it runs off screen; never while the reveal owns the camera.
  const refit = () => {
    const map = mapRef.current;
    const l = latest.current;
    if (!map || !l.journey) return;
    const frame = frameNow();
    if (frameInView(map, frame)) return;
    if (shouldFitJourney({ view: l.view, paused: follow.isPaused() })) fitJourneyFrame(map, frame, { view: l.view, sheetSize: l.sheetSize });
  };

  const active = Boolean(journey);
  const follow = useMemo(createJourneyFollow, []);

  // Keyed by trip and Journey only: a sheet resize, a late shape or a live tick never restarts it.
  useEffect(() => {
    const map = mapRef.current;
    mode.current = 'direct';
    if (!map || !active) return undefined;
    if (view !== 'detail') { played.current = flowKey.current; return undefined; }
    const key = `${tripKey}|${journey.id}`;
    if (played.current === key || reducedMotion()) return undefined;
    const flow = getFlow(map);
    if (!flow) return undefined;
    let live = true;
    mode.current = 'flow'; flowKey.current = key; fitOwned.current = true; busy.current = true; opened.current = journey; drawn.current = null;
    setNetworkHidden(map, true);
    flow.open(journey, tripKey).then(() => {
      if (!live) return;
      busy.current = false;
      if (!drawn.current && builtRef.current) { mode.current = 'direct'; drawn.current = builtRef.current; setNetworkHidden(map, true); setJourneyData(map, builtRef.current); } // the flow never drew: today's drawing
      refit();
    });
    return () => { live = false; stopFlow(); };
  }, [mapRef, active, view, journey?.id, tripKey]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  // A live tick with a new shape key, and a shape the routes hook got on its own (a re-routed walk).
  useEffect(() => {
    if (mode.current !== 'flow' || journey === opened.current) return;
    opened.current = journey;
    flowRef.current?.flow.update(journey);
  }, [journey]);
  useEffect(() => {
    if (mode.current === 'flow') routes.forEach((coords, i) => flowRef.current?.flow.setShape(i, coords));
  }, [routes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !built) return undefined;
    const redraw = () => { // a theme flip replaces the style and its layers
      setNetworkHidden(map, true);
      if (drawn.current) setJourneyData(map, drawn.current);
    };
    if (mode.current !== 'flow') { drawn.current = built; redraw(); }
    map.on('style.load', redraw);
    const markers = createJourneyMarkers(map, built);
    // Screen position and collisions only: no camera move, no rebuild on a live fix.
    const place = () => markers.place({ view, step: legIndex === undefined ? null : { legIndex, kind }, sheetSize });
    place();
    map.on('zoomend', place);
    map.on('moveend', place);
    return () => { map.off('style.load', redraw); map.off('zoomend', place); map.off('moveend', place); markers.remove(); };
  }, [mapRef, built, sheetSize]); // eslint-disable-line react-hooks/exhaustive-deps -- legIndex, kind and view rebuild `built`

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
      flowRef.current?.flow.destroy(); flowRef.current = null; played.current = null; flowKey.current = null; drawn.current = null;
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
    // The reveal flow made the first detail fit (150 ms); every later fit, a sheet resize or recenter during it too, is ours.
    const owned = fitOwned.current && view === 'detail';
    fitOwned.current = false;
    // One fit per view or step, padded for the sheet's target height, so the camera moves once.
    if (!owned && shouldFitJourney({ view, paused: follow.isPaused() })) fitJourneyFrame(map, frameNow(), { view, sheetSize });
    return undefined;
  }, [mapRef, active, journey?.id, tripKey, view, legIndex, kind, sheetSize, recenterTick, follow]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  useEffect(() => {
    if (!active || !routes.size || busy.current) return;
    refit();
  }, [routes.size]); // eslint-disable-line react-hooks/exhaustive-deps -- only a newly resolved route
}
