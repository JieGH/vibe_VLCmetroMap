// What a metro list shows while the official feed is down (ADR-0038): the line above "Due" and the sign on each timetable time.
import React from 'react';
import { Calendar } from 'lucide-react';
import { useTranslation } from '../i18n';
import { countdownHeat } from '../utils/countdownHeat';
import { Live } from './journey/journeyParts';

// The signal of Live, in red with a cross: shape, not only colour, tells it apart.
const DownSign = ({ color, size }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: color, flexShrink: 0 }}>
    <circle cx="5" cy="19" r="2.6" style={{ fill: color }} stroke="none" />
    <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 5 .8M19.2 15a16 16 0 0 1 .8 5M13.5 3.5l7 7M20.5 3.5l-7 7" />
  </svg>
);

/** Render it always and hand in `down`: a live region that already stands there is what a screen reader announces. */
export const FeedDownLine = ({ down, offline, empty, theme, compact }) => {
  const noTrains = empty && !offline; // FGV answered, without trains: grey, as the calendar sign
  const { t } = useTranslation();
  return (
    <div aria-live="polite">
      {down && (
        <p data-testid="feed-down" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: compact ? 3 : 7, margin: compact ? '0 -4px 3px' : '4px 6px 1px', fontSize: compact ? '.66rem' : '.84rem', fontWeight: 600, lineHeight: 1.3, color: 'var(--text-primary)' }}>
          <DownSign color={noTrains ? 'var(--text-secondary)' : countdownHeat(0, theme)} size={compact ? 12 : 16} />
          {t(offline ? 'stationPanel.feedOffline' : noTrains ? 'stationPanel.feedEmpty' : 'stationPanel.feedDown')}
        </p>
      )}
    </div>
  );
};

const TimetableSign = ({ gap = 0, size }) => {
  const { t } = useTranslation();
  return <Calendar data-testid="timetable-sign" role="img" aria-label={t('stationPanel.tabTimetable')} size={size} strokeWidth={2.2} style={{ color: 'var(--text-secondary)', flexShrink: 0, verticalAlign: 'middle', marginRight: gap }} />;
};

/** The sign before a metro time. Never the old-time signal (ADR-0038): an old row has no sign until an answer. */
export const FeedSign = ({ down, live, gap = 0, compact }) => {
  // A narrow card takes the signal's 13 px, or the destination is cut.
  if (down) return <TimetableSign gap={gap} size={compact ? 13 : 15} />;
  return live ? <span style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', flexShrink: 0, marginRight: gap }}><Live on /></span> : null;
};
