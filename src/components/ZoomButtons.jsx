// + and - for a mouse or trackpad (#387). Hidden by CSS unless the main pointer is precise and can hover.
import React, { useEffect, useRef, useState } from 'react';
import { Plus, Minus } from 'lucide-react';
import { useTranslation } from '../i18n';
import { CAMERA_EASE_MS } from '../utils/mapCamera';
import { reducedMotion } from '../utils/reducedMotion';

const ZoomButtons = ({ map, onPress }) => {
  const { t } = useTranslation();
  const [limits, setLimits] = useState({ min: false, max: false });
  const target = useRef(null); // where our own ease is going, null while none runs

  useEffect(() => {
    if (!map) return undefined;
    // Same values set again make React skip the render, so only a change of state re-renders.
    const update = () => {
      const z = map.getZoom();
      setLimits((old) => {
        const next = { min: z <= map.getMinZoom() + 0.001, max: z >= map.getMaxZoom() - 0.001 };
        return old.min === next.min && old.max === next.max ? old : next;
      });
    };
    const ended = () => { target.current = null; };
    update();
    map.on('zoomend', update);
    map.on('resize', update); // the minimum zoom follows the window size
    map.on('moveend', ended);
    return () => { map.off('zoomend', update); map.off('resize', update); map.off('moveend', ended); };
  }, [map]);

  const zoomBy = (step, originalEvent) => {
    onPress?.(); // Heading-up keeps the map moving, so it ends first (#546)
    // Another movement runs (a wheel zoom, a flight to a Station): let it arrive, then zoom from there.
    if (target.current === null && map.isMoving()) { map.once('moveend', () => zoomBy(step, originalEvent)); return; }
    // Fast clicks add up: they start from where our ease is going, not from the zoom in between.
    target.current = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), (target.current ?? map.getZoom()) + step));
    // One easeId: a new click goes on without a moveend. originalEvent: a hand moved the map (see MapView).
    map.easeTo({ zoom: target.current, duration: reducedMotion() ? 0 : CAMERA_EASE_MS, essential: true, easeId: 'zoom-buttons' }, { originalEvent });
  };

  return (
    <div className="zoom-buttons">
      <button type="button" className="zoom-button" disabled={!map || limits.max} onClick={(e) => zoomBy(1, e.nativeEvent)}
        title={t('zoom.in')} aria-label={t('zoom.in')}><Plus size={24} /></button>
      <button type="button" className="zoom-button" disabled={!map || limits.min} onClick={(e) => zoomBy(-1, e.nativeEvent)}
        title={t('zoom.out')} aria-label={t('zoom.out')}><Minus size={24} /></button>
    </div>
  );
};

export default ZoomButtons;
