import { useEffect, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { plannedDeparture } from '../../services/journeyPlanner/journeyShape';
import { shouldFitJourney } from '../../utils/journeyFollow';
import { createRevealFlow } from '../../utils/routeReveal/revealFlow';
import { createRouteReveal } from '../../utils/routeReveal/routeReveal';
import { layersRendered } from '../../utils/routeReveal/layersRendered';
import { frameInPaddedView, setJourneyData, setNetworkHidden, fitJourneyFrame } from '../../utils/journeyMapLayers';

export const REVEAL_MS = 400;
export const ZOOM_MS = 200;
const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';
const reducedMotion = () => { try { return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
const canDrawCanvas = () => { try { return Boolean(document.createElement('canvas').getContext('2d')); } catch { return false; } };

/** What decides a Leg's drawn shape: its Lines, planned Line, ends and stops. A live tick changes none of it. */
export const legShapeKey = (l) => JSON.stringify([l.type, l.lines, l.type === 'ride' ? plannedDeparture(l)?.line : null, l.from.coordinates, l.to.coordinates, l.stopIds?.length]);

/** Puts layer data on the map with the network hidden, and remembers it so a style swap can redraw it. */
export const drawLayers = (rv, map, data) => { rv.drawn = data; setNetworkHidden(map, true); setJourneyData(map, data); };
/** A style swap (theme flip) drops the layers: hide the network again and redraw what was last drawn (nothing yet during a reveal). */
export const redrawLayers = (rv, map) => { setNetworkHidden(map, true); if (rv.drawn) setJourneyData(map, rv.drawn); };

/**
 * The route reveal (utils/routeReveal) of a Journey's first detail view. While `rv.mode` is 'flow' only the flow draws the
 * layers; any failure leaves 'direct', today's drawing. Keyed by Origin, Destination and Journey id only, so a sheet resize,
 * a late shape or a live tick never restarts it. Returns the shared state object `rv` for the overlay hook.
 */
export function useRouteReveal({ mapRef, journey, view, placesKey, routes, shapeJobs, follow, latest, frameNow, builtRef }) {
  const rv = useRef({
    map: null, flow: null, waits: new Set(), cam: { stop: null },
    mode: 'direct', // 'flow' while the flow owns the layers
    drawn: null, // the layer data last put on the map
    key: null, // the key the flow last opened
    revealedKey: null, // the key whose reveal ran or was cut short by On trip: back to detail does not replay
    fitOwned: false, // the flow made the first detail fit
    busy: false, // the reveal is still running
    whenIdle: null, // called when it ends: the bus marker draws then (useBusMarker)
    heldRoute: false, // a route resolved while it ran
    flowJourney: null, // the journey object the flow was opened or last updated with
  });
  const active = Boolean(journey);

  const getFlow = (map) => {
    if (rv.current.map === map) return rv.current.flow;
    rv.current.flow?.destroy(); rv.current.flow = null; rv.current.map = null;
    try {
      rv.current.flow = createRevealFlow({
        map,
        zoomMs: ZOOM_MS,
        legKeyOf: legShapeKey,
        makeReveal: (onHandover) => createRouteReveal(map, { durationMs: REVEAL_MS, isDark, onHandover }),
        resolveShape: (leg, i) => shapeJobs.current?.[i] ?? null,
        build: (j, shapes) => buildJourneyOverlay({ journey: j, view: 'detail', step: null, position: null }, shapes),
        putLayers: (data) => { drawLayers(rv.current, map, data); return layersRendered(map, rv.current.waits); },
        fitCamera: (frame, ms) => new Promise((resolve) => {
          let inCall = true;
          const done = () => { clearTimeout(timer); map.off('moveend', onEnd); rv.current.cam.stop = null; resolve(); };
          const onEnd = () => { if (!inCall) done(); }; // a moveend inside fitBounds ends the move it interrupted, not ours
          const timer = setTimeout(done, ms + 900); // safety net only
          rv.current.cam.stop = done;
          map.on('moveend', onEnd);
          try { fitJourneyFrame(map, frame, { view: 'detail', sheetSize: latest.current.sheetSize, duration: ms }); } catch { done(); return; }
          inCall = false;
          if (!map.isMoving()) done(); // a jump, or nothing to move
        }),
      });
      rv.current.map = map;
      return rv.current.flow;
    } catch { return null; }
  };
  const stopFlow = () => { rv.current.flow?.close(); rv.current.cam.stop?.(); rv.current.waits.forEach((stop) => stop()); rv.current.busy = false; rv.current.whenIdle?.(); };

  // A late route refits only if it runs off screen.
  const refit = () => {
    const map = mapRef.current;
    const l = latest.current;
    if (!map || !l.journey) return;
    const frame = frameNow();
    if (frameInPaddedView(map, frame, { sheetSize: l.sheetSize })) return;
    if (shouldFitJourney({ view: l.view, paused: follow.isPaused() })) fitJourneyFrame(map, frame, { view: l.view, sheetSize: l.sheetSize });
  };

  useEffect(() => {
    const map = mapRef.current;
    rv.current.mode = 'direct';
    if (!map || !active) return undefined;
    if (view !== 'detail') { rv.current.revealedKey = rv.current.key; return undefined; }
    const key = `${placesKey}|${journey.id}`;
    if (rv.current.revealedKey === key || reducedMotion() || !canDrawCanvas()) return undefined;
    const flow = getFlow(map);
    if (!flow) return undefined;
    let live = true;
    Object.assign(rv.current, { mode: 'flow', key, fitOwned: true, busy: true, heldRoute: false, flowJourney: journey, drawn: null });
    setNetworkHidden(map, true);
    flow.open(journey, placesKey).then(() => {
      if (!live) return;
      rv.current.busy = false;
      if (!rv.current.drawn && builtRef.current) { rv.current.mode = 'direct'; drawLayers(rv.current, map, builtRef.current); } // the flow never drew: today's drawing
      if (rv.current.heldRoute && !follow.isPaused()) refit(); // not after a drag: it would jump back
      rv.current.whenIdle?.(); // the bus marker draws now
    });
    return () => { live = false; stopFlow(); };
  }, [mapRef, active, view, journey?.id, placesKey]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey

  // A live tick with a new shape key, and a shape the routes hook got on its own (a re-routed walk).
  useEffect(() => {
    if (rv.current.mode !== 'flow' || journey === rv.current.flowJourney) return;
    rv.current.flowJourney = journey;
    rv.current.flow?.update(journey);
  }, [journey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (rv.current.mode === 'flow') routes.forEach((coords, i) => rv.current.flow?.setShape(i, coords));
  }, [routes]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    const state = rv.current;
    if (!map || !active) return undefined;
    return () => { state.flow?.destroy(); Object.assign(state, { flow: null, map: null, revealedKey: null, key: null, drawn: null }); };
  }, [mapRef, active]); // eslint-disable-line react-hooks/exhaustive-deps

  return { rv, refit };
}
