// Shows while the map is turned; a press turns it north up (#544, ADR-0036).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { CAMERA_EASE_MS } from '../utils/mapCamera';
import { reducedMotion } from '../utils/reducedMotion';

const NorthButton = ({ map, onPress }) => {
  const { t } = useTranslation();
  const [turned, setTurned] = useState(false);

  const needle = useRef(null);
  // Written straight onto the element, so a turning map renders nothing.
  const point = useCallback(() => { if (needle.current && map) needle.current.style.transform = `rotate(${-map.getBearing()}deg)`; }, [map]);

  useEffect(() => {
    if (!map) return undefined;
    const update = () => { setTurned(map.getBearing() !== 0); point(); };
    update();
    map.on('rotate', update);
    return () => map.off('rotate', update);
  }, [map, point]);

  const waiting = useRef(null); // the press held back until the running movement ends
  useEffect(() => () => { if (waiting.current) { map.off('moveend', waiting.current); waiting.current = null; } }, [map]);

  if (!turned) return null;
  // No originalEvent: this is the app's own ease, so the centre pin stays where it is.
  const northUp = () => {
    if (waiting.current) return;
    // A flight to a Station runs: let it arrive, or the Station stays off screen (as ZoomButtons does).
    if (map.isMoving()) { waiting.current = () => { waiting.current = null; northUp(); }; map.once('moveend', waiting.current); return; }
    map.easeTo({ bearing: 0, duration: reducedMotion() ? 0 : CAMERA_EASE_MS, essential: true });
  };
  return (
    <button type="button" className="north-button" onClick={(e) => {
      // A keyboard press has no click count; the button is about to go, so the focus moves to the map.
      if (e.detail === 0) map.getCanvas().focus();
      onPress?.(); // Heading-up keeps the map moving, so it ends first (#546)
      northUp();
    }} title={t('north.up')} aria-label={t('north.up')}>
      <svg ref={(el) => { needle.current = el; point(); }} width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2l4.5 10h-9z" fill="var(--accent-ui)" />
        <path d="M12 22l-4.5-10h9z" fill="var(--float-outline)" />
      </svg>
    </button>
  );
};

export default NorthButton;
