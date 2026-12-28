import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { useTranslation } from '../i18n';
import { getClientDiagnostics } from '../utils/diagnostics';
import { isDeveloperClient } from '../utils/telemetry';
import { newAddressFor } from '../utils/movedNotice';
import { trapFocus } from '../utils/trapFocus';

const ANSWERED_KEY = 'metro_valencia_beta_invite_answered';
const DELAY_MS = 30 * 1000;

const wasAnswered = () => {
  try {
    return window.localStorage.getItem(ANSWERED_KEY) === '1';
  } catch {
    return false;
  }
};

const rememberAnswered = () => {
  try {
    window.localStorage.setItem(ANSWERED_KEY, '1');
  } catch {
    // Not remembered: the invite returns next visit, which is harmless.
  }
};

// navigator.webdriver: the speed bench and the picture scripts must not get the pop-up over them.
const mayInvite = () => !Capacitor.isNativePlatform() && !newAddressFor(window.location) && !navigator.webdriver && !wasAnswered();

/**
 * Website only: asks visitors to test the Android app and takes their Google Play email. It opens once the map has been ready
 * for 30 s and `idle` (nothing else open) holds; once open it stays. The email goes to /api/feedback and is kept nowhere here.
 */
const BetaInvite = ({ ready, idle }) => {
  const { t, language } = useTranslation();
  const [due, setDue] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('idle'); // 'idle' | 'submitting' | 'success' | 'error'

  useEffect(() => {
    if (!ready || !mayInvite()) return undefined;
    const timer = setTimeout(() => setDue(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  // Adjusted during render: opening is one-way, so `idle` turning false later cannot close it.
  if (due && idle) {
    setDue(false);
    setOpen(true);
  }

  const close = () => {
    rememberAnswered();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (status === 'submitting') return;
    setStatus('submitting');
    try {
      // No session id: the email must not be linked with usage events.
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '[Beta tester] Wants to test the Android app',
          email: email.trim(),
          metadata: getClientDiagnostics(language),
          ...(isDeveloperClient() && { noLog: true }),
        }),
      });
      if (!res.ok || (await res.json())?.success !== true) throw new Error('rejected');
      rememberAnswered();
      setStatus('success');
    } catch {
      setStatus('error');
    }
  };

  const sent = status === 'success';

  return createPortal(
    <div className="app-banner-backdrop" onClick={close}>
      <div
        role="dialog"
        ref={trapFocus}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="beta-invite-title"
        className="glass-panel app-banner-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="app-banner-header">
          <h2 id="beta-invite-title">{t(sent ? 'betaInvite.thanksTitle' : 'betaInvite.title')}</h2>
        </div>
        <div className="app-banner-body">
          {sent ? <p>{t('betaInvite.thanksBody')}</p> : (
            <>
              <p className="app-banner-intro">{t('betaInvite.why')}</p>
              <p>{t('betaInvite.body')}</p>
              <form className="feedback-field" onSubmit={submit}>
                <label htmlFor="beta-invite-email" className="feedback-label">{t('betaInvite.label')}</label>
                <input
                  id="beta-invite-email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={200}
                  className="feedback-input"
                  style={{ borderRadius: 'var(--radius-control)', minHeight: 48 }}
                  placeholder={t('betaInvite.placeholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={status === 'submitting'}
                />
                {status === 'error' && <div className="feedback-error-banner" role="alert">{t('betaInvite.error')}</div>}
                <button type="submit" className="feedback-submit-btn" disabled={status === 'submitting'}>
                  {t(status === 'submitting' ? 'betaInvite.sending' : 'betaInvite.submit')}
                </button>
              </form>
              <p className="app-banner-note">{t('betaInvite.privacy')}</p>
              <a className="app-banner-link" href={language === 'en' ? '/privacy/en' : '/privacy'} target="_blank" rel="noopener noreferrer">
                {t('betaInvite.privacyLink')}
              </a>
            </>
          )}
        </div>
        <button key={sent ? 'done' : 'later'} type="button" className="app-banner-done" onClick={close} autoFocus={sent}>
          {t(sent ? 'betaInvite.done' : 'betaInvite.later')}
        </button>
      </div>
    </div>,
    document.body,
  );
};

export default BetaInvite;
