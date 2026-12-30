import React from 'react';
import { ArrowUp } from 'lucide-react';
import { useTranslation } from '../../i18n';

const LOOKS = {
  // Solid yellow while the Journey Option list is the next step; green with white once a Journey is chosen or running.
  navigate: { color: '#16181d', background: '#FACC15', aria: 'journey.navigate' },
  go: { color: '#FFFFFF', background: '#2E7D32', label: 'journey.getMeHere' },
  onTrip: { color: '#FFFFFF', background: '#2E7D32', label: 'journey.onTrip' },
};

// The header button that opens the journey UI (an arrow in a circle), then the pill that starts the trip. 36 px high like the other header actions; the hit area comes from .get-me-here.
export default function GetMeHereButton({ onClick, mode = 'navigate' }) {
  const { t } = useTranslation();
  const { color, background, label, aria } = LOOKS[mode];
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onPointerDown={(e) => e.stopPropagation()}
      className="get-me-here"
      data-testid="get-me-here"
      data-mode={mode}
      aria-label={aria && t(aria)}
      title={aria && t(aria)}
      style={{
        height: 36, width: label ? undefined : 36, flexShrink: 0, marginRight: 4, borderRadius: 'var(--radius-control)', border: 'none', padding: label ? '0 10px' : 0, background, color,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer',
        fontSize: '.72rem', fontWeight: 700, whiteSpace: 'nowrap',
      }}
    >
      <ArrowUp size={label ? 14 : 20} aria-hidden="true" />{label && <> {t(label)}</>}
    </button>
  );
}
