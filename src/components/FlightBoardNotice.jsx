// What stands in for the Flight Board (#309) while its chunk loads, or when the chunk cannot load (offline). It is in the main bundle
// and as dark as the board, so the screen never goes blank or flashes, and it can always be closed.
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';

export default function FlightBoardNotice({ textKey, onClose }) {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={t('flights.name')} style={{ position: 'fixed', inset: 0, zIndex: 1000, boxSizing: 'border-box', background: '#0a0e14', color: '#f2f3f5', padding: 'calc(10px + env(safe-area-inset-top, 0px)) 10px 10px' }}>
      <button type="button" autoFocus onClick={onClose} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} aria-label={t('flights.close')} style={{ float: 'right', width: 44, height: 44, border: 0, borderRadius: '50%', background: 'rgba(255, 255, 255, .12)', color: 'inherit', cursor: 'pointer', outline: focused ? '3px solid #ffb224' : 'none', outlineOffset: 2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={20} aria-hidden="true" /></button>
      <p role="status" style={{ margin: 0, padding: '16px 10px', color: '#9aa4b2' }}>{t(textKey)}</p>
    </div>
  );
}
