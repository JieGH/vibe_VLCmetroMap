import React from 'react';
import { Navigation } from 'lucide-react';
import { useTranslation } from '../../i18n';

// The header pill that opens the journey UI in the sheet body. Same 32 px height and background as the other header actions.
export default function GetMeHereButton({ onClick }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="get-me-here"
      style={{
        height: 32, borderRadius: 16, border: 'none', padding: '0 10px',
        background: 'var(--bg-hover)', color: 'var(--text-primary)',
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
        fontSize: '.72rem', fontWeight: 700, whiteSpace: 'nowrap',
      }}
    >
      <Navigation size={14} /> {t('journey.getMeHere')}
    </button>
  );
}
