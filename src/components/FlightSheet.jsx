// The sheet of the Flight Board (#303, ADR-0027): the look and the gestures of the Renfe Station board, without a journey. It is in the main bundle,
// so the sheet is on screen while the board's chunk loads or when it cannot load, and it can always be closed.
import React, { useEffect, useRef, useState } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { useIsLandscape } from '../utils/useIsLandscape';
import { FLIGHT_BACK } from '../utils/flightBoard';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT } from './StationPanel';

const AIRPORT_CODE = 'VLC';
const ROUND = { width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' };

export default function FlightSheet({ onClose, children }) {
  const { t } = useTranslation();
  const landscape = useIsLandscape();
  const [isExpanded, setIsExpanded] = useState(true);
  const cardRef = useRef(null);
  const { handleProps, cardStyle: dragStyle, isDragging, isDismissing, triggerDismiss } = useDragToDismiss({
    cardRef, onDismiss: onClose, onExpand: () => setIsExpanded(true), onCollapse: () => setIsExpanded(false), isExpanded, landscape, threshold: 70,
  });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault(); // a station sheet under this one also listens to Escape and must stay
      if (window.dispatchEvent(new Event(FLIGHT_BACK, { cancelable: true }))) triggerDismiss(); // the board peels its own layers first
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [triggerDismiss]);

  return (
    <aside
      ref={cardRef}
      className="glass-panel station-panel flight-board"
      data-dismissing={isDismissing ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      {...handleProps}
      aria-label={t('flights.name')}
      data-landscape={landscape ? 'true' : 'false'}
      style={{
        position: 'absolute', zIndex: 30, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16,
        ...(landscape
          ? {
              top: 'calc(84px + env(safe-area-inset-top, 0px))', right: 16,
              maxHeight: 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))',
              height: isExpanded ? 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))' : 'auto',
              width: isExpanded ? 'min(820px, 68vw)' : 'min(380px, 34vw)',
              transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }
          : {
              left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
              maxHeight: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              height: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              transition: isDragging ? 'none' : 'max-height 0.36s cubic-bezier(0.32, 0.72, 0, 1), height 0.36s cubic-bezier(0.32, 0.72, 0, 1), transform 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }),
        ...dragStyle,
        ...(isDismissing && { animation: 'none' }),
      }}
    >
      {!landscape && (
        <div className="sheet-drag-handle-wrap" data-testid="station-drag-handle" data-drag-surface="true" style={{ padding: '6px 0 2px' }} {...handleProps}>
          <div className="sheet-drag-handle" />
        </div>
      )}
      <header
        className="station-panel-header"
        data-drag-surface="true"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)' }}
        {...(!landscape ? handleProps : {})}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
          <h2 style={{ fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: 0, margin: 0, wordBreak: 'break-word' }}>{t('flights.title')}</h2>
          <div className="station-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '.78rem', color: 'var(--text-secondary)' }}>{AIRPORT_CODE}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsExpanded((v) => !v); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-expand pressable"
            aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
            title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
            style={{ ...ROUND, background: isExpanded ? 'var(--accent-ui)' : 'var(--bg-hover)', color: isExpanded ? 'var(--bg-panel-solid)' : 'var(--text-primary)' }}
          >
            {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
          <button
            type="button"
            onClick={triggerDismiss}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('flights.close')}
            style={{ ...ROUND, background: 'var(--bg-hover)', color: 'var(--text-primary)' }}
          >
            <X size={16} />
          </button>
        </div>
      </header>
      {children}
    </aside>
  );
}
