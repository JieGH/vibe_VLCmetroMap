import React from 'react';
import { useTranslation } from '../i18n';

const button = { minHeight: 44, padding: '0 18px', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', fontSize: '0.92rem', fontWeight: 600, cursor: 'pointer' };

// What a part shows when its file could not load: where it would have been, with a way to try again.
export default function LoadFailed({ textKey, onRetryLoad, onClose, style }) {
  const { t } = useTranslation();
  return (
    <div role="status" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center', color: 'var(--text-primary)', ...style }}>
      <p style={{ margin: 0, fontSize: '.9rem', color: 'var(--text-secondary)' }}>{t(textKey)}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        {onRetryLoad && <button type="button" style={button} onClick={onRetryLoad}>{t('loadFailed.retry')}</button>}
        {onClose && <button type="button" style={button} onClick={onClose}>{t('common.close')}</button>}
      </div>
    </div>
  );
}

// The same, as a card at the bottom of the screen, for a part with no place of its own.
export function FloatingLoadFailed({ zIndex = 30, ...props }) {
  return <LoadFailed {...props} textKey="loadFailed.part" style={{ position: 'fixed', zIndex, left: '50%', transform: 'translateX(-50%)', bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', width: 'max-content', maxWidth: 'min(360px, calc(100vw - 24px))', boxSizing: 'border-box', padding: 16, borderRadius: 'var(--radius)', background: 'var(--bg-panel-solid)', border: '1px solid var(--border-color)', boxShadow: 'var(--shadow-panel)' }} />;
}
