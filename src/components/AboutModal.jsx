import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { SOURCES } from '../utils/sources';
import { useTranslation } from '../i18n';
import { reportsOn, setReportsOn } from '../utils/reportsSwitch';
import { ABOUT_BACK } from '../utils/androidBack';
import AppBadge, { VersionPill } from './AppBadge';
import { AUTHOR_NAME, CONTACT_EMAIL, policyUrl } from '../utils/contact';
import { trapFocus } from '../utils/trapFocus';

const muted = { color: 'var(--text-secondary)' };
const roundBtn = {
  width: '32px', height: '32px', borderRadius: '50%', border: 'none', background: 'var(--bg-hover)', color: 'var(--text-primary)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0,
};

const Row = ({ onClick, href, children }) => {
  const Tag = href ? 'a' : 'button';
  return (
    <Tag {...(href ? { href, ...(!href.startsWith('mailto:') && { target: '_blank', rel: 'noopener noreferrer' }) } : { type: 'button', onClick })} className="menu-row pressable" style={{ textDecoration: 'none' }}>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {href ? <ExternalLink size={14} style={muted} aria-hidden="true" /> : <ChevronRight size={16} style={muted} aria-hidden="true" />}
    </Tag>
  );
};

const Sources = ({ t, onOpenPackages }) => (
  <>
    <section style={{ margin: '-8px 0' }}>
      {SOURCES.map(({ id, name, credit, url }) => (
        <Row key={id} href={url}>
          <div>{name}</div>
          <div style={{ ...muted, fontSize: '0.74rem', fontWeight: 500 }}>{t(`aboutModal.source.${id}`)}</div>
          {credit && <div style={{ ...muted, fontSize: '0.74rem', fontWeight: 500 }}>{credit}</div>}
        </Row>
      ))}
    </section>
    <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, ...muted }}>{t('aboutModal.sourcesNote')}</p>
    <section style={{ margin: '-8px 0' }}><Row onClick={onOpenPackages}>{t('aboutModal.packages')}</Row></section>
  </>
);

// The list is a chunk of its own (virtual:licenses, made from the installed packages at build time): it loads when this view opens.
const Packages = ({ t }) => {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { import('virtual:licenses').then((m) => setList(m.default), () => setFailed(true)); }, []);
  if (failed) return <p style={{ margin: 0, ...muted }}>{t('aboutModal.loadError')}</p>;
  if (!list) return <p style={{ margin: 0, ...muted }}>{t('aboutModal.loading')}</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', margin: '-8px 0' }}>
      {list.map((p) => (
        <details key={p.name + p.version} style={{ borderTop: '1px solid var(--border-color)', padding: '10px 4px' }}>
          <summary style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '0.84rem', fontWeight: 600 }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{p.name} {p.version}</span>
            <span style={{ ...muted, fontWeight: 500, flexShrink: 0 }}>{p.license}</span>
          </summary>
          <pre style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', fontSize: '0.72rem', lineHeight: 1.4, ...muted }}>
            {p.text}
          </pre>
        </details>
      ))}
    </div>
  );
};

const PRIVACY_PARTS = ['sent', 'where', 'location', 'asks'];

// The switch first, then four short parts; the long explanations are in the policy (#407).
const Privacy = ({ t, language }) => {
  const [reports, setReports] = useState(reportsOn);
  const toggleReports = () => { setReportsOn(!reports); setReports(!reports); };
  return (
    <>
      <section>
        <button
          type="button" role="switch" aria-checked={reports} aria-describedby="about-reports-note" onClick={toggleReports} className="pressable hit-area"
          style={{
            width: '100%', minHeight: '44px', padding: '8px 16px', borderRadius: 'var(--switch-radius, var(--radius-control))',
            border: '1px solid var(--border-color)', background: 'var(--bg-hover)', color: 'var(--text-primary)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', fontWeight: 700, fontSize: '0.8rem', textAlign: 'left', cursor: 'pointer',
          }}
        >
          <span>{t('aboutModal.reportsLabel')}</span>
          <span aria-hidden="true" style={{ position: 'relative', width: '42px', height: '24px', borderRadius: '12px', flexShrink: 0, background: reports ? 'var(--accent-ui)' : 'var(--bg-hover-active)', transition: 'background 0.2s ease' }}>
            <span style={{ position: 'absolute', top: '3px', left: reports ? '21px' : '3px', width: '18px', height: '18px', borderRadius: '50%', background: reports ? 'var(--bg-panel-solid)' : 'var(--text-secondary)', transition: 'left 0.2s ease' }} />
          </span>
        </button>
        <div id="about-reports-note" style={{ marginTop: '6px', ...muted, fontSize: '0.74rem', lineHeight: 1.4 }}>{t('aboutModal.reportsNote')}</div>
      </section>
      {PRIVACY_PARTS.map((part) => (
        <section key={part}>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.9rem', fontWeight: 800 }}>{t(`aboutModal.privacy.${part}Title`)}</h3>
          <p style={{ margin: 0, ...muted }}>{t(`aboutModal.privacy.${part}Text`)}</p>
        </section>
      ))}
      <section style={{ margin: '-8px 0' }}>
        <Row href={policyUrl(language)}>{t('aboutModal.privacy.policy')}</Row>
        <Row href={`mailto:${CONTACT_EMAIL}`}>
          <div>{t('aboutModal.privacy.contact')}</div>
          <div style={{ ...muted, fontSize: '0.74rem', fontWeight: 500 }}>{CONTACT_EMAIL}</div>
        </Row>
      </section>
    </>
  );
};

const AboutSheet = ({ onClose, section, onOpenWhatsNew }) => {
  const { t, language } = useTranslation();
  const [page, setPage] = useState(section === 'privacy' ? 'privacy' : 'about');
  const parent = { packages: 'sources', sources: 'about' }[page]; // Privacy and About are where it opened: one step back closes
  // One step back: packages, sources, About, closed. Escape, the header button and Android Back (ABOUT_BACK, cancelled when it stepped) all use it.
  const back = () => (parent ? setPage(parent) : onClose());

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } };
    const onAndroidBack = (e) => { if (parent) { e.preventDefault(); setPage(parent); } };
    window.addEventListener('keydown', onKey);
    window.addEventListener(ABOUT_BACK, onAndroidBack);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(ABOUT_BACK, onAndroidBack); };
  });

  const title = { about: t('sidebar.about'), sources: t('aboutModal.sources'), packages: t('aboutModal.packagesTitle'), privacy: t('sidebar.privacy') }[page];

  return (
    <div
      className="about-modal-backdrop" onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(0, 0, 0, 0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '20px', paddingTop: 'calc(20px + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div
        role="dialog" ref={trapFocus} tabIndex={-1} aria-modal="true" aria-labelledby="about-modal-title" className="glass-panel about-modal-content" onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(480px, 100%)', maxHeight: 'calc(100dvh - 48px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
          display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 'var(--radius)', backgroundColor: 'var(--bg-panel-solid)',
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.55)', border: '1px solid var(--border-color)',
        }}
      >
        <div className="about-modal-header" style={{ padding: '16px 16px 14px 20px', display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
          {parent && <button type="button" onClick={back} aria-label={t('aboutModal.back')} className="about-round-btn pressable" style={roundBtn}><ChevronLeft size={18} /></button>}
          <h2 id="about-modal-title" style={{ flex: 1, minWidth: 0, margin: 0, fontSize: '1.15rem', fontWeight: 800, letterSpacing: '-0.3px' }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('aboutModal.closeAria')} className="about-modal-close about-round-btn pressable" style={roundBtn}><X size={18} /></button>
        </div>
        <div className="about-modal-body" style={{ flex: 1, overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '18px', fontSize: '0.84rem', lineHeight: 1.5 }}>
          {page === 'about' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <AppBadge size={56} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1.1rem' }}>Xarxa</div>
                  <VersionPill style={{ marginTop: '4px' }} onClick={onOpenWhatsNew} />
                  {onOpenWhatsNew && <div style={{ ...muted, fontSize: '0.72rem', marginTop: '2px' }}>{t('aboutModal.versionHint')}</div>}
                </div>
              </div>
              <p style={{ margin: 0, ...muted }}>{t('aboutModal.description')}</p>
              <section style={{ margin: '-8px 0' }}><Row onClick={() => setPage('sources')}>{t('aboutModal.sources')}</Row></section>
              <p style={{ margin: 0, fontSize: '0.78rem', ...muted }}>{t('aboutModal.copyright', { author: AUTHOR_NAME })}</p>
              <div className="sidebar-signature" style={{ marginTop: 0 }}>
                <span className="sidebar-signature-by">{t('sidebar.madeBy')}</span>
                <span className="sidebar-signature-name">{AUTHOR_NAME}</span>
              </div>
            </>
          )}
          {page === 'sources' && <Sources t={t} onOpenPackages={() => setPage('packages')} />}
          {page === 'packages' && <Packages t={t} />}
          {page === 'privacy' && <Privacy t={t} language={language} />}
        </div>
      </div>
    </div>
  );
};

/** About: the app, its sources and licences, and the open source list; also the Privacy screen, when opened with section 'privacy'. */
const AboutModal = ({ isOpen, ...props }) => (isOpen ? <AboutSheet {...props} /> : null);

export default AboutModal;
