import React from 'react';
import { ArrowUp } from 'lucide-react';

// A turn-right road sign (diamond with a right-turn arrow), lucide has none; drawn on lucide's 24 px grid.
const TurnRightSign = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2 22 12 12 22 2 12Z" />
    <path d="M9 15.5v-3a2 2 0 0 1 2-2h5" />
    <path d="m14 8 2.5 2.5L14 13" />
  </svg>
);
import { useTranslation } from '../../i18n';

const LOOKS = {
  // Yellow tint while the Journey Option list is the next step; green with gold once a Journey is chosen or running.
  navigate: { color: '#FACC15', background: 'color-mix(in srgb, #FACC15 18%, transparent)', Icon: TurnRightSign, label: 'journey.navigate' },
  go: { color: '#FFFFFF', background: '#2E7D32', Icon: ArrowUp, label: 'journey.getMeHere' },
  onTrip: { color: '#FFFFFF', background: '#2E7D32', Icon: ArrowUp, label: 'journey.onTrip' },
};

// The header pill that opens the journey UI, then starts the trip. Same 32 px height as the other header actions.
export default function GetMeHereButton({ onClick, mode = 'navigate' }) {
  const { t } = useTranslation();
  const { color, background, Icon, label } = LOOKS[mode];
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="get-me-here"
      data-mode={mode}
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
