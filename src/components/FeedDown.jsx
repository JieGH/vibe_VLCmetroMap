// What a metro or bus list shows while its feed is down (ADR-0038, ADR-0039): the line above "Due" and the sign on each timetable time.
import React from 'react';
import { Calendar, CircleQuestionMark } from 'lucide-react';
import { useTranslation } from '../i18n';
import { countdownHeat } from '../utils/countdownHeat';
import { Live } from './journey/journeyParts';

// The signal of Live, in red with a cross, in every state: shape, not only colour, tells it apart.
const DownSign = ({ color, size }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: color, flexShrink: 0 }}>
    <circle cx="5" cy="19" r="2.6" style={{ fill: color }} stroke="none" />
    <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 5 .8M19.2 15a16 16 0 0 1 .8 5M13.5 3.5l7 7M20.5 3.5l-7 7" />
  </svg>
);

/** Render it always and hand in `down`: a live region that already stands there is what a screen reader announces. */
export const FeedDownLine = ({ down, offline, empty, theme, compact, bus, name, diversion }) => {
  const noTrains = empty && !offline; // the feed answered, without vehicles
  const { t } = useTranslation();
  const words = t(offline ? 'stationPanel.feedOffline' : noTrains ? (bus ? 'stationPanel.feedEmptyBus' : 'stationPanel.feedEmpty') : 'stationPanel.feedDown');
  // "MB: sense autobusos en directe" is the longest line: smaller, and a little into the card's padding, to keep one line at 360 px.
  const long = compact && name && noTrains;
  const row = { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: compact ? 3 : 7, margin: compact ? (long ? '0 -8px 3px' : '0 -6px 3px') : '4px 6px 1px', fontSize: long ? '.6rem' : compact ? '.64rem' : '.84rem', fontWeight: 600, lineHeight: 1.3, color: 'var(--text-primary)' };
  const line = (
    <div aria-live="polite">
      {down && (
        <p data-testid="feed-down" style={row}>
          <DownSign color={countdownHeat(0, theme)} size={compact ? 12 : 16} />
          {name ? `${name}: ${words[0].toLowerCase()}${words.slice(1)}` : words}
        </p>
      )}
    </div>
  );
  if (diversion === undefined) return line;
  // "Diversion" shares the line, on the left; where both do not fit, the other one wraps under it. The gap is only there beside a word.
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: compact && diversion ? 20 : 0 }}>
      <div aria-live="polite">
        {diversion && (
          <p data-testid="diversion" style={{ ...row, margin: compact ? '0 -6px 3px' : row.margin, fontSize: compact ? '.64rem' : '.84rem' }}>
            <DiversionSign theme={theme} size={compact ? 12 : 16} />
            {t('serviceStatus.kind.diversion')}
          </p>
        )}
      </div>
      {line}
    </div>
  );
};

/** The sign of a line EMT reports as diverted here (ADR-0039): the red of the crossed signal. On a row it says the word. */
export const DiversionSign = ({ theme, size, gap = 0, label }) => (
  <CircleQuestionMark data-testid={label ? 'diversion-sign' : undefined} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} size={size} strokeWidth={2.2} style={{ color: countdownHeat(0, theme), flexShrink: 0, verticalAlign: 'middle', marginRight: gap }} />
);

const TimetableSign = ({ gap = 0, size }) => {
  const { t } = useTranslation();
  return <Calendar data-testid="timetable-sign" role="img" aria-label={t('stationPanel.tabTimetable')} size={size} strokeWidth={2.2} style={{ color: 'var(--text-secondary)', flexShrink: 0, verticalAlign: 'middle', marginRight: gap }} />;
};

/** One line for each network of a bus stop (ADR-0039). At a Shared Stop it names the network that fails; in the same state, one line has no name. */
export const BusFeedLines = ({ feeds, theme, compact, diversion = false }) => {
  const shared = feeds.length > 1;
  const [a, b] = feeds;
  const same = shared && a.down && b.down && a.offline === b.offline && a.empty === b.empty;
  return feeds.map((f, i) => (
    <FeedDownLine key={f.network} bus down={f.down && !(same && i)} offline={f.offline} empty={f.empty} name={shared && !same && !f.offline ? (compact && f.empty && f.network === 'metrobus' ? 'MB' : f.name) : undefined} theme={theme} compact={compact} diversion={f.network === 'emt' ? diversion : undefined} />
  ));
};

/** The sign before a metro time, or a bus timetable time. Never the old-time signal (ADR-0038): an old row has no sign until an answer. */
export const FeedSign = ({ down, live, gap = 0, compact, diverted, theme }) => {
  const { t } = useTranslation();
  if (diverted) return <DiversionSign theme={theme} gap={gap} size={compact ? 13 : 16} label={t('serviceStatus.kind.diversion')} />;
  // 13 px on the Connecting Trains cards; the other cards have no calendar in the two-column view (#578).
  if (down) return <TimetableSign gap={gap} size={compact ? 13 : 15} />;
  return live ? <span style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', flexShrink: 0, marginRight: gap }}><Live on /></span> : null;
};
