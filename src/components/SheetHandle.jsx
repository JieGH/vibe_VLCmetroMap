import React from 'react';
import { useTranslation } from '../i18n';

// The drag handle of a bottom sheet is also its size button (no expand button in the header there). A drag is not a tap:
// useDragToDismiss swallows the click after one. In a Journey the tap steps through its sizes (useJourneySheet).
export default function SheetHandle({ isExpanded, onToggle, journey, handleProps }) {
  const { t } = useTranslation();
  const key = journey?.snappable ? 'journey.sheetToggle' : isExpanded ? 'stationPanel.collapsePanelAria' : 'stationPanel.expandPanelAria';
  return (
    <button
      type="button"
      className="sheet-drag-handle-wrap"
      data-testid="station-drag-handle"
      data-drag-surface="true"
      style={{ padding: '6px 0 2px' }}
      onClick={journey?.snappable ? journey.handleClick : onToggle}
      aria-label={t(key)}
      aria-expanded={isExpanded}
      {...handleProps}
    >
      <span className="sheet-drag-handle" />
    </button>
  );
}
