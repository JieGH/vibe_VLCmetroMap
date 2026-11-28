import { useEffect, useMemo, useRef } from 'react';
import { buildJourneyOverlay } from '../../services/journeyPlanner/journeyOverlay';
import { plannedDeparture } from '../../services/journeyPlanner/journeyShape';
import { useJourneyRoutes } from './useJourneyRoutes';
import {
  setJourneyData, setNetworkHidden, createJourneyLabelMarker, syncLiveFix, fitJourneyFrame, removeJourneyOverlay,
} from '../../utils/journeyMapLayers';

const SHEET_SETTLE_MS = 800; // the sheet resizes for ~360 ms; fit again once it settles

/**
 * Draws the Journey Overlay on the map for `overlay` ({journey, view, step, position} from JourneyUI) and
 * frames it. `overlay` null removes everything. The map is a ref because MapView builds it asynchronously.
 */
export function useJourneyMapOverlay(mapRef, overlay) {
  // The live Journey is a new object every clock tick; its shape only changes with its legs or the chosen Line.
  const live = overlay?.journey ?? null;
  const shapeKey = live && JSON.stringify([live.id, live.legs.map((l) => [l.type, l.lines, (l.type === 'ride' ? plannedDeparture(l)?.line : null), l.from.coordinates, l.to.coordinates, l.stopIds?.length])]);
  const journey = useMemo(() => live, [shapeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = overlay?.view;
  const position = overlay?.position ?? null;
  const legIndex = overlay?.step?.legIndex;
  const kind = overlay?.step?.kind;
  const routes = useJourneyRoutes(journey, position);

  // Position only shapes the frame, and the frame is read on a view or step change, so a live fix must not rebuild this.
  /* eslint-disable react-hooks/exhaustive-deps */
  const built = useMemo(
    () => (journey ? buildJourneyOverlay({ journey, view, step: legIndex === undefined ? null : { legIndex, kind }, position }, routes) : null),
    [journey, view, legIndex, kind, routes],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  const builtRef = useRef(built);
  useEffect(() => { builtRef.current = built; }, [built]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !built) return undefined;
    const draw = () => { setNetworkHidden(map, true); setJourneyData(map, built); };
    draw();
    map.on('style.load', draw); // a theme flip replaces the style and its layers
    const markers = built.labels.map((l) => createJourneyLabelMarker(map, l));
    return () => { map.off('style.load', draw); markers.forEach((m) => m.remove()); };
  }, [mapRef, built]);

  const active = Boolean(journey);
  const fix = useRef(null);
  useEffect(() => {
    const map = mapRef.current;
    if (map && active) fix.current = syncLiveFix(map, fix.current, position);
  }, [mapRef, active, position]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    return () => { fix.current?.remove(); fix.current = null; removeJourneyOverlay(map); };
  }, [mapRef, active]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !active) return undefined;
    const fit = () => fitJourneyFrame(map, builtRef.current?.frame, { view });
    fit();
    const timer = setTimeout(fit, SHEET_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [mapRef, active, journey?.id, view, legIndex, kind, routes.size]); // eslint-disable-line react-hooks/exhaustive-deps -- journey.id stands for journey
}
