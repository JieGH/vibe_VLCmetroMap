import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../i18n';
import { END_TRIP_BACK } from '../../utils/androidBack';
import { trapFocus } from '../../utils/trapFocus';

/** Asks before an On trip ends. Portalled to body so a dragged or transformed sheet cannot offset it. */
export default function EndTripDialog({ onKeep, onEnd }) {
  const { t } = useTranslation();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onKeep();
    };
    const onBack = (e) => { e.preventDefault(); onKeep(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener(END_TRIP_BACK, onBack);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(END_TRIP_BACK, onBack); };
  }, [onKeep]);
  const button = { flex: 1, minHeight: 40, borderRadius: 'var(--radius-control)', border: 'none', cursor: 'pointer', fontSize: '.9rem', fontWeight: 700 };
  return createPortal(
    <div
      data-testid="end-trip-backdrop"
      onClick={onKeep}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: 110, backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        paddingTop: 'calc(20px + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div
        role="alertdialog"
        ref={trapFocus}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="end-trip-title"
        className="glass-panel"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(340px, 100%)', maxHeight: '100%', overflowY: 'auto', borderRadius: 'var(--radius)', padding: 20,
          background: 'var(--bg-panel-solid)', border: '1px solid var(--border-color)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)', display: 'flex', flexDirection: 'column', gap: 16,
        }}
      >
        <h2 id="end-trip-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>{t('journey.endTripTitle')}</h2>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="hit-area" data-autofocus onClick={onKeep} style={{ ...button, background: 'var(--bg-hover)', color: 'var(--text-primary)' }}>{t('journey.keepGoing')}</button>
          <button type="button" className="hit-area" onClick={onEnd} style={{ ...button, background: '#D32F2F', color: '#FFFFFF' }}>{t('journey.endTripConfirm')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
