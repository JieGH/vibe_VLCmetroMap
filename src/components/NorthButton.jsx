// Shows while the map is turned; a press turns it north up (#544, ADR-0036).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { CAMERA_EASE_MS } from '../utils/mapCamera';
import { reducedMotion } from '../utils/reducedMotion';

const NorthButton = ({ map }) => {
  const { t } = useTranslation();
  const [turned, setTurned] = useState(false);

  const needle = useRef(null);
  // Written straight onto the element, so a turning map renders nothing.
  const point = useCallback(() => { if (needle.current && map) needle.current.style.transform = `rotate(${-map.getBearing()}deg)`; }, [map]);

  useEffect(() => {
    if (!map) return undefined;
    const update = () => { setTurned(Math.abs(map.getBearing()) > 0.01); point(); };
    update();
    map.on('rotate', update);
    return () => map.off('rotate', update);
  }, [map, point]);

  if (!turned) return null;
  // No originalEvent: this is the app's own ease, so the centre pin stays where it is.
  const northUp = () => map.easeTo({ bearing: 0, duration: reducedMotion() ? 0 : CAMERA_EASE_MS, essential: true });
  return (
    <button type="button" className="north-button" onClick={northUp} title={t('north.up')} aria-label={t('north.up')}>
      <svg ref={(el) => { needle.current = el; point(); }} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2l4.5 10h-9z" fill="currentColor" />
        <path d="M12 22l-4.5-10h9z" fill="var(--text-muted)" />
      </svg>
    </button>
  );
};

export default NorthButton;
