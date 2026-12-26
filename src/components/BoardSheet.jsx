// The shared sheet of the Flight Board (#303, ADR-0027) and the service status (ADR-0026): the look and the gestures of the Renfe Station board, without a journey.
// It is in the main bundle, so the sheet is on screen while a board's chunk loads or when it cannot load, and it can always be closed.
import React, { useEffect, useRef, useState } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { useIsLandscape } from '../utils/useIsLandscape';
import { FLIGHT_BACK } from '../utils/flightBoard';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT } from './StationPanel';

export default function BoardSheet({ onClose, className, label, title, meta, mark, closeLabel, action, children }) {
  const { t } = useTranslation();
  const landscape = useIsLandscape();
  const [isExpanded, setIsExpanded] = useState(true);
  const cardRef = useRef(null);
  const { handleProps, cardStyle: dragStyle, isDragging, isDismissing, triggerDismiss } = useDragToDismiss({
    cardRef, onDismiss: onClose, onExpand: () => setIsExpanded(true), isExpanded, landscape, threshold: 70,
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
      className={`glass-panel station-panel ${className}`}
      data-dismissing={isDismissing ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      {...handleProps}
      aria-label={label}
      data-landscape={landscape ? 'true' : 'false'}
      style={{
        position: 'absolute', zIndex: 30, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 'var(--radius)',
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
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 12px', padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)' }}
        {...(!landscape ? handleProps : {})}
      >
        {mark}
        <div style={{ minWidth: 0, width: 'min-content', display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 auto', overflow: 'hidden' }}>
          <h2 style={{ fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: 0, margin: 0, overflowWrap: 'break-word' }}>{title}</h2>
          {meta && <div className="station-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '.78rem', color: 'var(--text-secondary)' }}>{meta}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0, marginLeft: 'auto' }}>
          {action}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsExpanded((v) => !v); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-expand pressable"
            aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
            title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
          >
            {isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button
            type="button"
            onClick={triggerDismiss}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={closeLabel}
          >
            <X size={18} />
          </button>
        </div>
      </header>
      {children}
    </aside>
  );
}
