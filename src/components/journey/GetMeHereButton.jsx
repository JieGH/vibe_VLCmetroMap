import React from 'react';
import { Navigation } from 'lucide-react';
import { useTranslation } from '../../i18n';

// The header pill "Navigate" that opens the journey UI in the sheet body. Same 32 px height as the other header actions.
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
        // The app's live green (index.css gradient end): white text stays readable on it.
        background: '#2E7D32', color: '#FFFFFF',
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
        fontSize: '.72rem', fontWeight: 700, whiteSpace: 'nowrap',
      }}
    >
      <Navigation size={14} /> {t('journey.getMeHere')}
    </button>
  );
}
