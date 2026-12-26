// + and - for a mouse or trackpad (#387). Hidden by CSS unless the main pointer is precise and can hover.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Minus } from 'lucide-react';
import { useTranslation } from '../i18n';
import { CAMERA_EASE_MS } from '../utils/mapCamera';
import { reducedMotion } from '../utils/reducedMotion';

const ZoomButtons = ({ map }) => {
  const { t } = useTranslation();
  const [limits, setLimits] = useState({ min: false, max: false });
  const target = useRef(null);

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
    update();
    map.on('zoomend', update);
    map.on('resize', update); // the minimum zoom follows the window size
    return () => { map.off('zoomend', update); map.off('resize', update); };
  }, [map]);

  const zoomBy = useCallback((step) => {
    // Fast clicks aim at the zoom already asked for, not at the animated one in between.
    const from = map.isZooming() && target.current != null ? target.current : map.getZoom();
    target.current = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), from + step));
    map.easeTo({ zoom: target.current, duration: reducedMotion() ? 0 : CAMERA_EASE_MS, essential: true });
  }, [map]);

  return (
    <div className="zoom-buttons">
      <button type="button" className="zoom-button" disabled={limits.max} onClick={() => zoomBy(1)}
        title={t('zoom.in')} aria-label={t('zoom.in')}><Plus size={24} /></button>
      <button type="button" className="zoom-button" disabled={limits.min} onClick={() => zoomBy(-1)}
        title={t('zoom.out')} aria-label={t('zoom.out')}><Minus size={24} /></button>
    </div>
  );
};

export default ZoomButtons;
