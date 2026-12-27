import React, { useEffect } from 'react';
import { useTranslation } from '../i18n';

/**
 * Material-style dialog shown on Android before the first system location
 * prompt. Class names carry the `md-` prefix so android.css can style them; the
 * inline styles are only the minimum to be usable unstyled.
 */
const LocationRationale = ({ onAllow, onDecline }) => {
  const { t } = useTranslation();

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onDecline();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDecline]);

  return (
    <div
      className="md-dialog-scrim"
      onClick={onDecline}
      style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', padding: 'calc(20px + env(safe-area-inset-top, 0px)) 5vw calc(20px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div
        className="md-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="md-location-rationale-title"
        aria-describedby="md-location-rationale-body"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 'min(90vw, 360px)', maxHeight: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', padding: 24, borderRadius: 'var(--radius)', background: 'var(--bg-panel-solid, #1D1D29)', color: 'var(--text-primary)' }}
      >
        <h2 id="md-location-rationale-title" className="md-dialog-title">{t('locate.rationaleTitle')}</h2>
        {/* tabIndex: at large text this scrolls, and the arrow keys need the focus in it. */}
        <p id="md-location-rationale-body" className="md-dialog-body" tabIndex={0} style={{ overflowY: 'auto', minHeight: 0 }}>{t('locate.rationaleBody')}</p>
        <div className="md-dialog-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="md-button md-button-text" onClick={onDecline}>
            {t('locate.rationaleDecline')}
          </button>
          <button type="button" className="md-button md-button-filled" onClick={onAllow} autoFocus>
            {t('locate.rationaleAllow')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LocationRationale;
