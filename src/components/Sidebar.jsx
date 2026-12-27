import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Info, LayoutDashboard, MessageSquare, Minus, Plus, Sun, Moon, SunMoon, RefreshCw, ShieldCheck } from 'lucide-react';
import { FONT_SIZE_CONFIG, FONT_SIZES } from '../utils/fontSize';
import { MOBILE_BREAKPOINT_PX, currentWindow, fitsDashboard } from '../utils/layout';
import { APP_RELEASE } from '../utils/appRelease';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation, SUPPORTED_LANGUAGES, languageCode } from '../i18n';
import { isAndroid } from '../utils/platform';
import { Capacitor } from '@capacitor/core';
import AppBadge from './AppBadge';
import { AndroidIcon, AppDownloadSheet } from './AppDownloadBanner';
import { isIosDevice } from '../utils/appDownload';

// Icon-only buttons: sun, moon, and a half-sun-half-moon for "follow the phone".
const THEME_MODES = [
  { id: 'light', key: 'themeLight', Icon: Sun },
  { id: 'dark', key: 'themeDark', Icon: Moon },
  { id: 'system', key: 'themeAuto', Icon: SunMoon },
];

const useIsMobile = () => {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT_PX
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= MOBILE_BREAKPOINT_PX);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return isMobile;
};

const MenuRow = ({ onClick, title, icon, label, chevron }) => (
  <button
    type="button"
    onClick={onClick}
    className="menu-row pressable"
    title={title}
  >
    <span className="menu-row-icon">{icon}</span>
    <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
    {chevron && <ChevronRight size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} aria-hidden="true" />}
  </button>
);

const Sidebar = ({
  isOpen,
  onToggleSidebar,
  onClose,
  onOpenAbout,
  onOpenFeedback,
  onOpenDashboard,
  onOpenAppDownload,
  update,
  fontSize = 'default',
  onSelectFontSize,
  themeMode = 'system',
  onSelectTheme,
}) => {
  const isMobile = useIsMobile();
  const [internalDownloadOpen, setInternalDownloadOpen] = useState(false);

  const handleClose = useCallback(() => {
    if (onClose) {
      onClose();
    } else if (onToggleSidebar) {
      onToggleSidebar();
    }
  }, [onClose, onToggleSidebar]);

  const offerable = typeof navigator !== 'undefined' && !Capacitor.isNativePlatform() && !isAndroid();
  const ios = typeof navigator !== 'undefined' && isIosDevice(navigator.userAgent, navigator.maxTouchPoints);

  const handleOpenDownload = () => {
    if (onOpenAppDownload) {
      onOpenAppDownload();
    } else {
      setInternalDownloadOpen(true);
    }
  };
  // On Android the open sidebar is a modal navigation drawer; say so to TalkBack. Closed, it is no dialog: a hidden one would still stop Escape from closing the sheets (they skip while any dialog exists).
  const drawerAria = isAndroid() && isOpen ? { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Xarxa' } : {};
  // Not trapFocus: the menu stays in the page when it is closed. Opening moves the focus into the menu, closing gives it back to what opened it (the menu button), unless the focus went elsewhere on purpose.
  const sideRef = useRef(null);
  const openerRef = useRef(null);
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (isOpen === wasOpen.current) return;
    wasOpen.current = isOpen;
    const side = sideRef.current;
    if (isOpen) {
      openerRef.current = document.activeElement;
      side?.focus({ preventScroll: true });
      return;
    }
    const opener = openerRef.current;
    openerRef.current = null;
    const at = document.activeElement;
    if (opener?.isConnected && opener !== document.body && (!at || at === document.body || side?.contains(at))) opener.focus({ preventScroll: true });
  }, [isOpen]);
  const { t, language, setLanguage } = useTranslation();
  const { handleProps, cardStyle: dragStyle, isDismissing, isDragging } = useDragToDismiss({
    onDismiss: handleClose,
    enabled: isMobile && isOpen,
    threshold: 70,
  });

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]:not(.sidebar)')) return;
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  return (
    <>
      {/* Backdrop for closing menu card by tapping outside on the map */}
      <div
        className={`sidebar-backdrop ${isOpen ? 'active' : ''}`}
        onClick={handleClose}
        aria-hidden="true"
        data-testid="sidebar-backdrop"
      />

      {/* Sidebar Container */}
      <div 
        ref={sideRef}
        tabIndex={-1}
        inert={!isOpen}
        className={`sidebar glass-panel ${!isOpen ? 'collapsed' : ''}`} 
        data-dismissing={isDismissing ? 'true' : 'false'}
        data-dragging={isDragging ? 'true' : 'false'}
        style={{ padding: '20px', ...dragStyle }}
        {...drawerAria}
        {...handleProps}
      >
        {/* Mobile drag handle for swipe-down dismiss */}
        <div
          className="sheet-drag-handle-wrap mobile-only-drag-handle"
          data-testid="sidebar-drag-handle"
          {...handleProps}
        >
          <div className="sheet-drag-handle" />
        </div>

        <div
          className="sidebar-header"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          {...(isMobile ? handleProps : {})}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <AppBadge size={40} />
            <div>
              <h1 style={{ fontSize: '1.1rem', fontWeight: 700, letterSpacing: '-0.3px' }}>Xarxa</h1>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t('sidebar.subtitle')}</div>
            </div>
          </div>

          <button 
            onClick={handleClose}
            onPointerDown={(e) => e.stopPropagation()}
            className="sidebar-close-btn"
            aria-label={isOpen ? t('sidebar.collapseSidebar') : t('sidebar.expandSidebar')}
            title={isOpen ? t('sidebar.collapseSidebar') : t('sidebar.expandSidebar')}
          >
            <ChevronLeft size={18} />
          </button>
        </div>

        <div className="sidebar-body" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
          {/* Settings row: Text size, Appearance, and Language as three compact toggles */}
          <div className="sidebar-compact-row sidebar-settings-row">
            {/* Text size: a stepper showing S / M / L / XL */}
            <div className="sidebar-font-size-section">
              {(() => {
                const current = FONT_SIZE_CONFIG[fontSize] ? fontSize : 'default';
                const index = FONT_SIZES.indexOf(current);
                const step = (delta) => onSelectFontSize && onSelectFontSize(FONT_SIZES[index + delta]);
                return (
                  <div className="size-stepper segmented-control" role="group" aria-label={t('sidebar.textSizeSelectionAria')}>
                    <button
                      type="button"
                      className="size-stepper-btn pressable"
                      onClick={() => step(-1)}
                      disabled={index <= 0}
                      aria-label={t('sidebar.textSmaller')}
                      title={t('sidebar.textSmaller')}
                    >
                      <Minus size={15} aria-hidden="true" />
                    </button>
                    <span
                      className="size-stepper-value"
                      aria-live="polite"
                      title={t(`sidebar.fontSize.${current}`)}
                      aria-label={t(`sidebar.fontSize.${current}`)}
                    >
                      {FONT_SIZE_CONFIG[current].shortLabel}
                    </span>
                    <button
                      type="button"
                      className="size-stepper-btn pressable"
                      onClick={() => step(1)}
                      disabled={index >= FONT_SIZES.length - 1}
                      aria-label={t('sidebar.textLarger')}
                      title={t('sidebar.textLarger')}
                    >
                      <Plus size={15} aria-hidden="true" />
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Appearance: sun, moon, or follow the phone, as icons */}
            <div className="sidebar-appearance-section">
              <div className="theme-icon-group segmented-control" role="group" aria-label={t('sidebar.appearanceAria')}>
                {THEME_MODES.map(({ id, key, Icon }) => {
                  const isSelected = themeMode === id;
                  const label = t(`sidebar.${key}`);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectTheme && onSelectTheme(id)}
                      className={`pressable theme-icon-btn ${isSelected ? 'active' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={label}
                      title={label}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Language: EN, ES, VAL as compact toggles */}
            <div className="sidebar-language-section">
              <div className="lang-icon-group segmented-control" role="group" aria-label={t('sidebar.language')}>
                {SUPPORTED_LANGUAGES.map((lang) => {
                  const isSelected = language === lang;
                  const name = t(`sidebar.languageNames.${lang}`);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(lang)}
                      className={`pressable lang-icon-btn ${isSelected ? 'active' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={t('sidebar.languageOptionAria', { language: name })}
                      title={name}
                    >
                      <span className="lang-code-text">{languageCode(lang)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {onOpenDashboard && fitsDashboard(...currentWindow()) && (
            <MenuRow onClick={onOpenDashboard} title={t('app.dashboardModeTitle')} icon={<LayoutDashboard size={16} aria-hidden="true" />} label={t('sidebar.dashboard')} />
          )}

          {offerable && (
            <button
              type="button"
              onClick={handleOpenDownload}
              className="menu-row sidebar-android-btn pressable"
              aria-label={t('sidebar.androidAppAria')}
              title={t('sidebar.androidApp')}
            >
              <span className="menu-row-icon" style={{ height: '32px', borderRadius: '8px', background: 'rgba(61, 220, 132, 0.12)' }}>
                <AndroidIcon size={20} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, lineHeight: 1.3 }}>
                  {t('sidebar.androidApp')}
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', lineHeight: 1.3, marginTop: '2px' }}>
                  {t('sidebar.androidAppDesc')}
                </div>
              </div>
              <ChevronRight size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} aria-hidden="true" />
            </button>
          )}

          {internalDownloadOpen && createPortal(
            <AppDownloadSheet ios={ios} onClose={() => setInternalDownloadOpen(false)} />,
            document.body
          )}

          <MenuRow onClick={onOpenFeedback} icon={<MessageSquare size={16} color="var(--accent-blue, #007AFF)" aria-hidden="true" />} label={t('sidebar.contact')} chevron />
          <MenuRow onClick={() => onOpenAbout('privacy')} icon={<ShieldCheck size={16} aria-hidden="true" />} label={t('sidebar.privacy')} chevron />
          <MenuRow onClick={() => onOpenAbout()} icon={<Info size={16} aria-hidden="true" />} label={t('sidebar.about')} chevron />

          {update && (
            <button
              type="button"
              onClick={update.status === 'update' ? update.openCard : update.checkNow}
              className="menu-row sidebar-update-btn pressable"
            >
              <span className="menu-row-icon"><RefreshCw size={16} aria-hidden="true" /></span>
              <span aria-live="polite">
                {{
                  checking: t('appUpdate.checking'),
                  current: t('appUpdate.current', { installed: update.installed }),
                  error: t('appUpdate.error'),
                  update: t('appUpdate.updateTo', { version: update.version }),
                }[update.status] || t('appUpdate.check')}
              </span>
              {update.status === 'update' && <span className="update-dot" role="img" aria-label={t('appUpdate.dotAria')} />}
            </button>
          )}

          <div style={{ marginTop: '4px', paddingTop: '12px', borderTop: '1px solid var(--border-color)', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
            {t('sidebar.version', { version: APP_RELEASE })}
          </div>

        </div>
      </div>
    </>
  );
};

export default Sidebar;

