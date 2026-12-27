import React, { useEffect, useRef } from 'react';
import { useTranslation } from '../i18n';

const POLICY = { en: 'https://xarxa.net/privacy/en' }; // the other languages read the Spanish page first

// Equal in size and weight on purpose: neither answer is nudged (#406).
const buttonStyle = { flex: 1, minHeight: 48, borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)', background: 'var(--bg-hover-active)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' };

/** The first-start question on automatic reports. `onClose` is no answer: Escape and Android Back come here. */
const ReportsAskCard = ({ onAnswer, onClose }) => {
  const { t, language } = useTranslation();
  const card = useRef(null);
  useEffect(() => { card.current.focus(); }, []); // the card, not a button: a focused answer would be a nudge
  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', padding: 20 }}
    >
      <div
        ref={card}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reports-ask-title"
        aria-describedby="reports-ask-body"
        className="glass-panel"
        style={{ width: 'min(360px, 100%)', padding: '24px 24px 8px', borderRadius: 'var(--radius)', background: 'var(--bg-panel-solid)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', boxShadow: '0 20px 48px rgba(0, 0, 0, 0.55)', outline: 'none' }}
      >
        <h2 id="reports-ask-title" style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 800 }}>{t('reportsAsk.title')}</h2>
        <p id="reports-ask-body" style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.45, color: 'var(--text-secondary)' }}>{t('reportsAsk.body')}</p>
        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button type="button" className="pressable" style={buttonStyle} onClick={() => onAnswer(false)}>{t('reportsAsk.no')}</button>
          <button type="button" className="pressable" style={buttonStyle} onClick={() => onAnswer(true)}>{t('reportsAsk.yes')}</button>
        </div>
        <a href={POLICY[language] || 'https://xarxa.net/privacy'} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48, marginTop: 4, fontSize: '0.76rem', fontWeight: 600, color: 'var(--accent-blue, #007AFF)' }}>
          {t('reportsAsk.policy')}
        </a>
      </div>
    </div>
  );
};

export default ReportsAskCard;
