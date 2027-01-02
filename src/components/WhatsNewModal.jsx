import React, { useEffect } from 'react';
import { X, MessageSquare, Check } from 'lucide-react';
import { useTranslation } from '../i18n';
import AppBadge, { VersionPill } from './AppBadge';
import { trapFocus } from '../utils/trapFocus';
import { markWhatsNewSeen } from '../utils/whatsNew';
import en from '../i18n/translations/whatsNew/en';
import es from '../i18n/translations/whatsNew/es';
import ca from '../i18n/translations/whatsNew/ca';

const TEXTS = { en, es, ca };

/**
 * Native-feeling "What's New" modal dialog.
 * Displays concise bullet points (two lines total per section).
 * Provides a direct gateway to contact the author for feedback or requests.
 */
const WhatsNewModal = ({ isOpen, onClose, onOpenFeedback }) => {
  const { t, language } = useTranslation();
  const texts = TEXTS[language];

  // Seen once it was on screen and went away, so a load that failed marks nothing.
  useEffect(() => (isOpen ? () => markWhatsNewSeen() : undefined), [isOpen]);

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
    { title: texts.itemMetroDirectTitle, desc: texts.itemMetroDirectDesc },
    { title: texts.itemAllRoomTitle, desc: texts.itemAllRoomDesc },
    { title: texts.itemServerDownTitle, desc: texts.itemServerDownDesc },
    { title: texts.itemNoticeGroupsTitle, desc: texts.itemNoticeGroupsDesc },
    { title: texts.itemFeedDownAllTitle, desc: texts.itemFeedDownAllDesc },
    { title: texts.itemFeedDownTitle, desc: texts.itemFeedDownDesc },
    { title: texts.itemStatusButtonTitle, desc: texts.itemStatusButtonDesc },
    { title: texts.itemHeadingUpTitle, desc: texts.itemHeadingUpDesc },
    { title: texts.itemLayersTitle, desc: texts.itemLayersDesc },
    { title: texts.itemSmallTabsTitle, desc: texts.itemSmallTabsDesc },
    { title: texts.itemLowBarTitle, desc: texts.itemLowBarDesc },
    { title: texts.itemNoticeBlockTitle, desc: texts.itemNoticeBlockDesc },
    { title: texts.itemNarrowHeaderTitle, desc: texts.itemNarrowHeaderDesc },
    { title: texts.itemZoomOutTitle, desc: texts.itemZoomOutDesc },
    { title: texts.itemMbBadgeTitle, desc: texts.itemMbBadgeDesc },
    { title: texts.itemNoticeSignsTitle, desc: texts.itemNoticeSignsDesc },
    { title: texts.itemNoticeStopTitle, desc: texts.itemNoticeStopDesc },
    { title: texts.itemNoticeJourneyTitle, desc: texts.itemNoticeJourneyDesc },
    { title: texts.itemAllNightTitle, desc: texts.itemAllNightDesc },
    { title: texts.itemBackTitle, desc: texts.itemBackDesc },
    { title: texts.itemEdgeSheetsTitle, desc: texts.itemEdgeSheetsDesc },
    { title: texts.itemThreeTabsTitle, desc: texts.itemThreeTabsDesc },
    { title: texts.itemContrastTitle, desc: texts.itemContrastDesc },
    { title: texts.itemStreetNamesTitle, desc: texts.itemStreetNamesDesc },
    { title: texts.itemMenuTitle, desc: texts.itemMenuDesc },
    { title: texts.itemLanguageTitle, desc: texts.itemLanguageDesc },
    { title: texts.itemThemeTitle, desc: texts.itemThemeDesc },
    { title: texts.itemTripRestartTitle, desc: texts.itemTripRestartDesc },
    { title: texts.itemTextSizeTitle, desc: texts.itemTextSizeDesc },
    { title: texts.itemWideTitle, desc: texts.itemWideDesc },
    { title: texts.itemSidewaysTitle, desc: texts.itemSidewaysDesc },
    { title: texts.itemRenfeNavTitle, desc: texts.itemRenfeNavDesc },
    { title: texts.itemStatusWhyTitle, desc: texts.itemStatusWhyDesc },
    { title: texts.itemAirportNavTitle, desc: texts.itemAirportNavDesc },
    { title: texts.itemTicketTimeTitle, desc: texts.itemTicketTimeDesc },
    { title: texts.itemFasterTitle, desc: texts.itemFasterDesc },
    { title: texts.itemFindStationTitle, desc: texts.itemFindStationDesc },
    { title: texts.itemSwipeTitle, desc: texts.itemSwipeDesc },
    { title: texts.itemControlsTitle, desc: texts.itemControlsDesc },
    { title: texts.itemFixes327Title, desc: texts.itemFixes327Desc },
    { title: texts.itemLoadRetryTitle, desc: texts.itemLoadRetryDesc },
    { title: texts.itemPrivacyTitle, desc: texts.itemPrivacyDesc },
    { title: texts.itemCheckInTitle, desc: texts.itemCheckInDesc },
    { title: texts.itemColoursTitle, desc: texts.itemColoursDesc },
    { title: texts.itemFlightsTitle, desc: texts.itemFlightsDesc },
    { title: texts.itemServiceStatusTitle, desc: texts.itemServiceStatusDesc },
    { title: texts.itemCancelledTitle, desc: texts.itemCancelledDesc },
    { title: texts.itemWholeListTitle, desc: texts.itemWholeListDesc },
    { title: texts.itemOperatorsTitle, desc: texts.itemOperatorsDesc },
    { title: texts.itemClockTitle, desc: texts.itemClockDesc },
    { title: texts.itemAllTrainsTitle, desc: texts.itemAllTrainsDesc },
    { title: texts.itemFarJourneysTitle, desc: texts.itemFarJourneysDesc },
    { title: texts.itemRenfeDelayTitle, desc: texts.itemRenfeDelayDesc },
    { title: texts.itemRenfeRouteTitle, desc: texts.itemRenfeRouteDesc },
    { title: texts.itemMetrobusTabTitle, desc: texts.itemMetrobusTabDesc },
    { title: texts.itemRenfeTabTitle, desc: texts.itemRenfeTabDesc },
    { title: texts.itemRenfeTimetableTitle, desc: texts.itemRenfeTimetableDesc },
    { title: texts.itemRenfeFixTitle, desc: texts.itemRenfeFixDesc },
    { title: texts.itemRenfeTitle, desc: texts.itemRenfeDesc },
    { title: texts.itemRenfeBoardTitle, desc: texts.itemRenfeBoardDesc },
    { title: texts.itemRenfeConnectTitle, desc: texts.itemRenfeConnectDesc },
    { title: texts.itemRenfeMapTitle, desc: texts.itemRenfeMapDesc },
    { title: texts.itemMetroBusJourneyTitle, desc: texts.itemMetroBusJourneyDesc },
    { title: texts.itemMetroBusTitle, desc: texts.itemMetroBusDesc },
    { title: texts.itemSameBusTitle, desc: texts.itemSameBusDesc },
    { title: texts.itemOnRouteTitle, desc: texts.itemOnRouteDesc },
    { title: texts.itemWholeRouteTitle, desc: texts.itemWholeRouteDesc },
    { title: texts.itemTripFollowTitle, desc: texts.itemTripFollowDesc },
    { title: texts.itemWhereToTitle, desc: texts.itemWhereToDesc },
    { title: texts.itemRevealTitle, desc: texts.itemRevealDesc },
    { title: texts.itemTripSteadyTitle, desc: texts.itemTripSteadyDesc },
    { title: texts.itemOptionsTitle, desc: texts.itemOptionsDesc },
    { title: texts.itemSignsTitle, desc: texts.itemSignsDesc },
    { title: texts.itemTripPositionTitle, desc: texts.itemTripPositionDesc },
    { title: texts.itemPlacesTitle, desc: texts.itemPlacesDesc },
    { title: texts.itemSheetSizeTitle, desc: texts.itemSheetSizeDesc },
    { title: texts.itemNavTitle, desc: texts.itemNavDesc },
    { title: texts.itemTripTitle, desc: texts.itemTripDesc },
    { title: texts.itemAddressTitle, desc: texts.itemAddressDesc },
    { title: texts.itemBusTimetableTitle, desc: texts.itemBusTimetableDesc },
    { title: texts.itemTimetable1Title, desc: texts.itemTimetable1Desc },
    { title: texts.itemTimetable2Title, desc: texts.itemTimetable2Desc },
    { title: texts.itemFluidMotionTitle, desc: texts.itemFluidMotionDesc },
    { title: texts.itemZoomTitle, desc: texts.itemZoomDesc },
    { title: texts.itemNearTitle, desc: texts.itemNearDesc },
    { title: texts.itemFastBusTitle, desc: texts.itemFastBusDesc },
    { title: texts.itemPinZoomTitle, desc: texts.itemPinZoomDesc },
    { title: texts.itemBigTitle, desc: texts.itemBigDesc },
    { title: texts.itemNetTitle, desc: texts.itemNetDesc },
    { title: texts.itemVpnTitle, desc: texts.itemVpnDesc },
    { title: texts.itemSearchTitle, desc: texts.itemSearchDesc },
    { title: texts.itemTidyMapTitle, desc: texts.itemTidyMapDesc },
    { title: texts.itemBusTitle, desc: texts.itemBusDesc },
    { title: texts.itemSplitTitle, desc: texts.itemSplitDesc },
    { title: texts.itemFollowTitle, desc: texts.itemFollowDesc },
    { title: texts.itemStopsTitle, desc: texts.itemStopsDesc },
    { title: texts.item1Title, desc: texts.item1Desc },
    { title: texts.item2Title, desc: texts.item2Desc },
    { title: texts.item3Title, desc: texts.item3Desc },
    { title: texts.item4Title, desc: texts.item4Desc },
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
                  {texts.title}
                </h2>
                <VersionPill style={{ fontSize: '0.7rem', padding: '2px 8px' }} />
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                {texts.subtitle}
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
                    background: 'var(--accent-ui)',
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
                color: 'var(--accent-ui)',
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
              <span>{texts.contactAuthorForMore}</span>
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
              background: 'var(--accent-ui)',
              color: 'var(--bg-panel-solid)',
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
            <span>{texts.close}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default WhatsNewModal;
