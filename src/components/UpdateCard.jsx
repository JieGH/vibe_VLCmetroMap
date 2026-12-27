import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { APK_URL, RELEASE_URL } from '../utils/appDownload';
import { trapFocus } from '../utils/trapFocus';

/**
 * "Update available" card (Android app only). Same look as the app download sheet. Both links are plain
 * anchors to github.com: Capacitor's WebViewClient hands any other host to the system (ACTION_VIEW), so the
 * browser downloads the file and the WebView never leaves the app.
 */
const UpdateCard = ({ version, installed, onClose }) => {
  const { t } = useTranslation();
  const primary = useRef(null);

  useEffect(() => {
    primary.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="app-banner-backdrop" onClick={onClose}>
      <div
        role="dialog"
        ref={trapFocus}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="update-card-title"
        className="glass-panel app-banner-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="app-banner-header">
          <h2 id="update-card-title">{t('appUpdate.title')}</h2>
          <button type="button" className="app-banner-close" onClick={onClose} aria-label={t('appBanner.dismissAria')}>
            <X size={18} />
          </button>
        </div>
        <div className="app-banner-body">
          <p className="app-banner-intro">{t('appUpdate.body', { version, installed })}</p>
          <a ref={primary} className="app-banner-download" href={APK_URL}>{t('appUpdate.download')}</a>
          <a className="app-banner-link" href={RELEASE_URL}>{t('appUpdate.changes')}</a>
          <p className="app-banner-note">{t('appUpdate.note')}</p>
        </div>
        <button type="button" className="app-banner-done" onClick={onClose}>{t('appUpdate.later')}</button>
      </div>
    </div>
  );
};

export default UpdateCard;
