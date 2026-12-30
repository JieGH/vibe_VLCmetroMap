import React, { useEffect } from 'react';
import { X, MessageSquare, Check } from 'lucide-react';
import { useTranslation } from '../i18n';
import AppBadge, { VersionPill } from './AppBadge';
import { trapFocus } from '../utils/trapFocus';

/**
 * Native-feeling "What's New" modal dialog.
 * Displays concise bullet points (two lines total per section).
 * Provides a direct gateway to contact the author for feedback or requests.
 */
const WhatsNewModal = ({ isOpen, onClose, onOpenFeedback }) => {
  const { t } = useTranslation();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const features = [
    { title: t('whatsNew.itemZoomOutTitle'), desc: t('whatsNew.itemZoomOutDesc') },
    { title: t('whatsNew.itemMetroRetryTitle'), desc: t('whatsNew.itemMetroRetryDesc') },
    { title: t('whatsNew.itemMbBadgeTitle'), desc: t('whatsNew.itemMbBadgeDesc') },
    { title: t('whatsNew.itemNoticeSignsTitle'), desc: t('whatsNew.itemNoticeSignsDesc') },
    { title: t('whatsNew.itemNoticeStopTitle'), desc: t('whatsNew.itemNoticeStopDesc') },
    { title: t('whatsNew.itemNoticeJourneyTitle'), desc: t('whatsNew.itemNoticeJourneyDesc') },
    { title: t('whatsNew.itemAllNightTitle'), desc: t('whatsNew.itemAllNightDesc') },
    { title: t('whatsNew.itemBackTitle'), desc: t('whatsNew.itemBackDesc') },
    { title: t('whatsNew.itemEdgeSheetsTitle'), desc: t('whatsNew.itemEdgeSheetsDesc') },
    { title: t('whatsNew.itemThreeTabsTitle'), desc: t('whatsNew.itemThreeTabsDesc') },
    { title: t('whatsNew.itemContrastTitle'), desc: t('whatsNew.itemContrastDesc') },
    { title: t('whatsNew.itemStreetNamesTitle'), desc: t('whatsNew.itemStreetNamesDesc') },
    { title: t('whatsNew.itemMenuTitle'), desc: t('whatsNew.itemMenuDesc') },
    { title: t('whatsNew.itemLanguageTitle'), desc: t('whatsNew.itemLanguageDesc') },
    { title: t('whatsNew.itemThemeTitle'), desc: t('whatsNew.itemThemeDesc') },
    { title: t('whatsNew.itemTripRestartTitle'), desc: t('whatsNew.itemTripRestartDesc') },
    { title: t('whatsNew.itemTextSizeTitle'), desc: t('whatsNew.itemTextSizeDesc') },
    { title: t('whatsNew.itemWideTitle'), desc: t('whatsNew.itemWideDesc') },
    { title: t('whatsNew.itemSidewaysTitle'), desc: t('whatsNew.itemSidewaysDesc') },
    { title: t('whatsNew.itemRenfeNavTitle'), desc: t('whatsNew.itemRenfeNavDesc') },
    { title: t('whatsNew.itemStatusWhyTitle'), desc: t('whatsNew.itemStatusWhyDesc') },
    { title: t('whatsNew.itemAirportNavTitle'), desc: t('whatsNew.itemAirportNavDesc') },
    { title: t('whatsNew.itemTicketTimeTitle'), desc: t('whatsNew.itemTicketTimeDesc') },
    { title: t('whatsNew.itemFasterTitle'), desc: t('whatsNew.itemFasterDesc') },
    { title: t('whatsNew.itemFindStationTitle'), desc: t('whatsNew.itemFindStationDesc') },
    { title: t('whatsNew.itemSwipeTitle'), desc: t('whatsNew.itemSwipeDesc') },
    { title: t('whatsNew.itemControlsTitle'), desc: t('whatsNew.itemControlsDesc') },
    { title: t('whatsNew.itemFixes327Title'), desc: t('whatsNew.itemFixes327Desc') },
    { title: t('whatsNew.itemLoadRetryTitle'), desc: t('whatsNew.itemLoadRetryDesc') },
    { title: t('whatsNew.itemPrivacyTitle'), desc: t('whatsNew.itemPrivacyDesc') },
    { title: t('whatsNew.itemCheckInTitle'), desc: t('whatsNew.itemCheckInDesc') },
    { title: t('whatsNew.itemColoursTitle'), desc: t('whatsNew.itemColoursDesc') },
    { title: t('whatsNew.itemFlightsTitle'), desc: t('whatsNew.itemFlightsDesc') },
    { title: t('whatsNew.itemServiceStatusTitle'), desc: t('whatsNew.itemServiceStatusDesc') },
    { title: t('whatsNew.itemCancelledTitle'), desc: t('whatsNew.itemCancelledDesc') },
    { title: t('whatsNew.itemWholeListTitle'), desc: t('whatsNew.itemWholeListDesc') },
    { title: t('whatsNew.itemOperatorsTitle'), desc: t('whatsNew.itemOperatorsDesc') },
    { title: t('whatsNew.itemClockTitle'), desc: t('whatsNew.itemClockDesc') },
    { title: t('whatsNew.itemAllTrainsTitle'), desc: t('whatsNew.itemAllTrainsDesc') },
    { title: t('whatsNew.itemFarJourneysTitle'), desc: t('whatsNew.itemFarJourneysDesc') },
    { title: t('whatsNew.itemRenfeDelayTitle'), desc: t('whatsNew.itemRenfeDelayDesc') },
    { title: t('whatsNew.itemRenfeRouteTitle'), desc: t('whatsNew.itemRenfeRouteDesc') },
    { title: t('whatsNew.itemMetrobusTabTitle'), desc: t('whatsNew.itemMetrobusTabDesc') },
    { title: t('whatsNew.itemRenfeTabTitle'), desc: t('whatsNew.itemRenfeTabDesc') },
    { title: t('whatsNew.itemRenfeTimetableTitle'), desc: t('whatsNew.itemRenfeTimetableDesc') },
    { title: t('whatsNew.itemRenfeFixTitle'), desc: t('whatsNew.itemRenfeFixDesc') },
    { title: t('whatsNew.itemRenfeTitle'), desc: t('whatsNew.itemRenfeDesc') },
    { title: t('whatsNew.itemRenfeBoardTitle'), desc: t('whatsNew.itemRenfeBoardDesc') },
    { title: t('whatsNew.itemRenfeConnectTitle'), desc: t('whatsNew.itemRenfeConnectDesc') },
    { title: t('whatsNew.itemRenfeMapTitle'), desc: t('whatsNew.itemRenfeMapDesc') },
    { title: t('whatsNew.itemMetroBusJourneyTitle'), desc: t('whatsNew.itemMetroBusJourneyDesc') },
    { title: t('whatsNew.itemMetroBusTitle'), desc: t('whatsNew.itemMetroBusDesc') },
    { title: t('whatsNew.itemSameBusTitle'), desc: t('whatsNew.itemSameBusDesc') },
    { title: t('whatsNew.itemOnRouteTitle'), desc: t('whatsNew.itemOnRouteDesc') },
    { title: t('whatsNew.itemWholeRouteTitle'), desc: t('whatsNew.itemWholeRouteDesc') },
    { title: t('whatsNew.itemTripFollowTitle'), desc: t('whatsNew.itemTripFollowDesc') },
    { title: t('whatsNew.itemWhereToTitle'), desc: t('whatsNew.itemWhereToDesc') },
    { title: t('whatsNew.itemRevealTitle'), desc: t('whatsNew.itemRevealDesc') },
    { title: t('whatsNew.itemTripSteadyTitle'), desc: t('whatsNew.itemTripSteadyDesc') },
    { title: t('whatsNew.itemOptionsTitle'), desc: t('whatsNew.itemOptionsDesc') },
    { title: t('whatsNew.itemSignsTitle'), desc: t('whatsNew.itemSignsDesc') },
    { title: t('whatsNew.itemTripPositionTitle'), desc: t('whatsNew.itemTripPositionDesc') },
    { title: t('whatsNew.itemPlacesTitle'), desc: t('whatsNew.itemPlacesDesc') },
    { title: t('whatsNew.itemSheetSizeTitle'), desc: t('whatsNew.itemSheetSizeDesc') },
    { title: t('whatsNew.itemNavTitle'), desc: t('whatsNew.itemNavDesc') },
    { title: t('whatsNew.itemTripTitle'), desc: t('whatsNew.itemTripDesc') },
    { title: t('whatsNew.itemAddressTitle'), desc: t('whatsNew.itemAddressDesc') },
    { title: t('whatsNew.itemBusTimetableTitle'), desc: t('whatsNew.itemBusTimetableDesc') },
    { title: t('whatsNew.itemTimetable1Title'), desc: t('whatsNew.itemTimetable1Desc') },
    { title: t('whatsNew.itemTimetable2Title'), desc: t('whatsNew.itemTimetable2Desc') },
    { title: t('whatsNew.itemFluidMotionTitle'), desc: t('whatsNew.itemFluidMotionDesc') },
    { title: t('whatsNew.itemZoomTitle'), desc: t('whatsNew.itemZoomDesc') },
    { title: t('whatsNew.itemNearTitle'), desc: t('whatsNew.itemNearDesc') },
    { title: t('whatsNew.itemFastBusTitle'), desc: t('whatsNew.itemFastBusDesc') },
    { title: t('whatsNew.itemPinZoomTitle'), desc: t('whatsNew.itemPinZoomDesc') },
    { title: t('whatsNew.itemBigTitle'), desc: t('whatsNew.itemBigDesc') },
    { title: t('whatsNew.itemNetTitle'), desc: t('whatsNew.itemNetDesc') },
    { title: t('whatsNew.itemVpnTitle'), desc: t('whatsNew.itemVpnDesc') },
    { title: t('whatsNew.itemSearchTitle'), desc: t('whatsNew.itemSearchDesc') },
    { title: t('whatsNew.itemTidyMapTitle'), desc: t('whatsNew.itemTidyMapDesc') },
    { title: t('whatsNew.itemBusTitle'), desc: t('whatsNew.itemBusDesc') },
    { title: t('whatsNew.itemSplitTitle'), desc: t('whatsNew.itemSplitDesc') },
    { title: t('whatsNew.itemFollowTitle'), desc: t('whatsNew.itemFollowDesc') },
    { title: t('whatsNew.itemStopsTitle'), desc: t('whatsNew.itemStopsDesc') },
    { title: t('whatsNew.item1Title'), desc: t('whatsNew.item1Desc') },
    { title: t('whatsNew.item2Title'), desc: t('whatsNew.item2Desc') },
    { title: t('whatsNew.item3Title'), desc: t('whatsNew.item3Desc') },
    { title: t('whatsNew.item4Title'), desc: t('whatsNew.item4Desc') },
  ];

  return (
    <div
      className="whats-new-modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        paddingTop: 'calc(20px + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div
        role="dialog"
        ref={trapFocus}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="whats-new-modal-title"
        className="glass-panel whats-new-modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(480px, 100%)',
          maxHeight: 'calc(100dvh - 48px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
          borderRadius: 'var(--radius)',
          background: 'var(--bg-panel-solid)',
          border: '1px solid var(--border-color)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-color)',
            background: 'var(--bg-hover)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <AppBadge size={36} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2
                  id="whats-new-modal-title"
                  style={{
                    fontSize: '1.05rem',
                    fontWeight: 800,
                    margin: 0,
                    color: 'var(--text-primary)',
                    lineHeight: 1.2,
                  }}
                >
                  {t('whatsNew.title')}
                </h2>
                <VersionPill style={{ fontSize: '0.7rem', padding: '2px 8px' }} />
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                {t('whatsNew.subtitle')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="whats-new-close-icon-btn"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              flexShrink: 0,
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Compact Bullet Points Body */}
        <div
          style={{
            padding: '16px 20px',
            overflowY: 'auto',
          }}
        >
          <ul
            role="list"
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {features.map((feature, idx) => (
              <li
                key={idx}
                role="listitem"
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '10px',
                  lineHeight: 1.35,
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background: 'var(--accent-blue, #007AFF)',
                    flexShrink: 0,
                    transform: 'translateY(-2px)',
                  }}
                  aria-hidden="true"
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {feature.title}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '1px' }}>
                    {feature.desc}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '16px 20px',
            borderTop: '1px solid var(--border-color)',
            background: 'var(--bg-hover)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {onOpenFeedback && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFeedback();
              }}
              className="whats-new-contact-btn"
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border-color)',
                background: 'rgba(0, 122, 255, 0.08)',
                color: 'var(--accent-blue, #007AFF)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                transition: 'all 0.15s ease',
              }}
            >
              <MessageSquare size={15} />
              <span>{t('whatsNew.contactAuthorForMore')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="whats-new-confirm-btn"
            style={{
              width: '100%',
              padding: '11px 16px',
              borderRadius: 'var(--radius-control)',
              border: 'none',
              background: 'var(--accent-blue, #007AFF)',
              color: '#ffffff',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              transition: 'opacity 0.15s ease',
            }}
          >
            <Check size={16} />
            <span>{t('whatsNew.close')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default WhatsNewModal;
