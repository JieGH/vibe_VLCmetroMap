import React from 'react';
import { ArrowUp, CornerUpRight } from 'lucide-react';
import { useTranslation } from '../../i18n';

const LOOKS = {
  // Yellow tint while the Journey Option list is the next step; green with white once a Journey is chosen or running.
  navigate: { color: '#FACC15', background: 'color-mix(in srgb, #FACC15 18%, transparent)', Icon: CornerUpRight, label: 'journey.nav', aria: 'journey.navigate' },
  go: { color: '#FFFFFF', background: '#2E7D32', Icon: ArrowUp, label: 'journey.getMeHere' },
  onTrip: { color: '#FFFFFF', background: '#2E7D32', Icon: ArrowUp, label: 'journey.onTrip' },
};

// The header pill that opens the journey UI, then starts the trip. Same 32 px height as the other header actions.
export default function GetMeHereButton({ onClick, mode = 'navigate' }) {
  const { t } = useTranslation();
  const { color, background, Icon, label, aria } = LOOKS[mode];
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="get-me-here"
      data-mode={mode}
      aria-label={aria && t(aria)}
      style={{
        height: 32, borderRadius: 16, border: 'none', padding: '0 10px', background, color,
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
        fontSize: '.72rem', fontWeight: 700, whiteSpace: 'nowrap',
      }}
    >
      <Icon size={14} /> {t(label)}
    </button>
  );
}
