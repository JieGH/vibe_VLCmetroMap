// Pieces shared by the journey list, the detail and the On trip view (#172, #173).
import React from 'react';
import { TransferSign } from './EntryExitSigns';
import { MetroMark, EmtMark, MetrobusMark, RenfeMark, WalkMark } from '../ModeMarks';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import RenfeLineBadge from '../RenfeLineBadge';
import NoticeLine from '../NoticeLine';
import { countdownHeat, countdownLabel, countdownUnit, showsClock, CANCELLED_NAME_STYLE, cancelledWordStyle } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';
import { quiet } from './journeyStyles';
import { formatClock } from '../../services/journeyPlanner/journeyShape';
import { walkMinutesShown } from '../../services/journeyPlanner/walkPace';
import { formatKm } from '../../utils/formatKm';
import { busNetworkOf, isBusLeg, isMetrobus, isRenfe, networkOf } from '../../services/journeyPlanner/legMode';

// Signal waves. Green and solid: real time. Yellow and dotted: a timetable time. Nothing when `on` is null: a walk, or a summary of departures that carry their own mark.
export function Live({ on }) {
  const { t } = useTranslation();
  if (on == null) return null;
  const color = on ? '#4CAF50' : 'var(--entry-sign)';
  return (
    <svg data-testid={on ? 'live' : 'not-live'} className={on ? 'pulse' : undefined} {...(on ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('journey.notLive') })} viewBox="0 0 24 24" width={13} height={13} fill="none" strokeWidth="2.3" strokeLinecap="round" style={{ stroke: color, flexShrink: 0 }}>
      <circle cx="5" cy="19" r="2.6" stroke="none" style={{ fill: color }} />
      <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16" strokeDasharray={on ? undefined : '0.1 4.4'} />
    </svg>
  );
}

export const WalkChip = ({ minutes }) => {
  const { t } = useTranslation();
  return (
    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <WalkMark size={13} />{minutes} {t('common.min')}
    </span>
  );
};

// The filled tile that opens a Walk step: the walking figure, or the transfer sign between two rides.
export const WalkTile = ({ transfer = false }) => (
  <span aria-hidden="true" data-testid="walk-tile" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '1.375rem', height: '1.375rem', borderRadius: 6, background: 'color-mix(in srgb, var(--text-primary) 14%, transparent)', color: 'var(--text-primary)', flexShrink: 0 }}>
    {transfer ? <TransferSign size={16} /> : <WalkMark style={{ height: '1.0625rem', width: 'auto' }} />}
  </span>
);

const countStyle = { fontWeight: 900, fontSize: '1.15em', color: 'var(--text-primary)' };

// EMT and MetroBus legs are drawn alike; MetroBus only changes the brand (mark, badge, colour).

// A Renfe Ride Leg takes the Renfe chip, glyph and train number; the rest of its card is a Metro's.
export const LegBadge = ({ leg, ...props }) => {
  const Badge = isBusLeg(leg) ? BusLineBadge : isRenfe(leg.mode) ? RenfeLineBadge : MetroLineBadge;
  return <Badge {...props} network={isBusLeg(leg) ? busNetworkOf(leg) : networkOf(leg)} />;
};

export const PlaceMark = ({ place }) => (place.kind === 'station' ? (isRenfe(place.network) ? <RenfeMark /> : <MetroMark />) : place.kind === 'busStop' ? (isMetrobus(place.network) ? <MetrobusMark /> : <EmtMark />) : null);

// "Walk to [m] Ayora", led by "Transfer" between two rides.
export function WalkText({ leg, transfer }) {
  const { t } = useTranslation();
  return (
    <span style={{ flex: 1, minWidth: 0 }}>
      {transfer && <b style={{ fontWeight: 900, marginRight: 8 }}>{t('journey.transfer')}{' '}</b>}
      <PlaceText i18nKey="journey.walkTo" param="name" place={leg.to} />
    </span>
  );
}

// "800 m · 11 min walk"; over 800 m (the planner's normal reach) "Long walk: 2.1 km, 27 min" (#247).
export function WalkSize({ leg }) {
  const { t, language } = useTranslation();
  const n = walkMinutesShown(leg);
  if (leg.metres <= 800) return <>{leg.metres} m · {t('journey.walkMin', { n })}</>;
  return <>{t('journey.longWalk', { km: formatKm(leg.metres, language), n })}</>;
}

// A translated sentence with its count set apart in bold: "6 stops".
export function CountText({ i18nKey, n }) {
  const { t } = useTranslation();
  const [before, after] = t(i18nKey, { n: '\uE001' }).split('\uE001');
  return <>{before}<b style={countStyle}>{n}</b>{after}</>;
}

// A translated sentence with the place's mode mark inline before its name: "Walk to [m] Ayora".
export function PlaceText({ i18nKey, count, param, place }) {
  const { t } = useTranslation();
  const parts = t(i18nKey, { n: '\uE002', [param]: '\uE001' }).split(/([\uE001\uE002])/);
  return <>{parts.map((p, i) => (p === '\uE001' ? <React.Fragment key={i}><PlaceMark place={place} /> {place.name}</React.Fragment> : p === '\uE002' ? <b key={i} style={countStyle}>{count}</b> : p))}</>;
}

const COMPACT_BADGE_PX = 18;

// 1-2 lines sit in a row at standard size; 3+ lines stack into a compact grid so cards and chains stay uncramped.
export const Badges = ({ leg, marks }) => {
  const n = leg.lines.length;
  const stacked = n >= 3;
  const cols = stacked ? Math.min(4, Math.ceil(n / 2)) : n;
  const size = stacked ? COMPACT_BADGE_PX : undefined;
  return (
    <span
      data-testid="leg-badges"
      data-stacked={stacked ? 'true' : undefined}
      style={
        stacked
          ? { display: 'inline-grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 2, alignItems: 'center', flexShrink: 0 }
          : { display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }
      }
    >
      {leg.lines.map((line) => <LegBadge key={line} leg={leg} line={line} size={size} mark={marks?.[line]} />)}
    </span>
  );
};

// The Notice Line of one Ride Leg, from what useLegNotices says of it.
export const LegNotice = ({ leg, said, now }) => (said.notices.length
  ? <NoticeLine network={said.network} notices={said.notices} boardLines={leg.lines} now={now} />
  : null);

export const Mins = ({ value, live }) => {
  const { t } = useTranslation();
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 3, whiteSpace: 'nowrap' }}>
      <Live on={live} />
      <span style={{ fontSize: '1.15rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      <span style={{ fontSize: '.68rem', color: 'var(--text-secondary)', fontWeight: 700 }}>{t('common.min')}</span>
    </span>
  );
};

// One departure as a row body: line badge, headsign (one line), clock time, countdown. Past 60 minutes the countdown is the clock, so it shows once.
export function DepartureLine({ leg, d, nowMin, theme, state, marks }) {
  const { t } = useTranslation();
  return (
    <>
      <LegBadge leg={leg} line={d.line ?? leg.lines[0]} mark={marks?.[d.line ?? leg.lines[0]]} />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(d.cancelled && CANCELLED_NAME_STYLE) }}>{d.headsign ?? leg.headsign}</span>
      {d.number && <span style={quiet}>{d.number}</span>}
      {d.cancelled ? <span style={{ ...cancelledWordStyle(theme), fontSize: '0.86rem', whiteSpace: 'nowrap' }}>{t('renfe.cancelled')}</span> : (
        <>
          {d.platform && <span style={quiet}>{t('renfe.platform', { platform: d.platform })}</span>}
          {!showsClock((d.atMin - nowMin) * 60) && <span style={quiet}>{formatClock(d.atMin)}</span>}
          <Countdown departure={d} nowMin={nowMin} theme={theme} state={state} />
        </>
      )}
    </>
  );
}

// The existing departure look: heat colour, number, unit; Live marks whether the value is real time.
export function Countdown({ departure, state, compact, nowMin, theme }) {
  const { t } = useTranslation();
  const seconds = Math.max(0, (departure.atMin - nowMin) * 60);
  const unit = countdownUnit(seconds);
  return (
    <span
      data-state={state}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: compact ? 2 : 4, padding: compact ? '3px 4px' : '3px 6px', borderRadius: 6, flexShrink: 0,
        background: theme === 'light' ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.18)', opacity: state === 'missed' ? 0.45 : 1,
      }}
    >
      <Live on={Boolean(departure.live)} />
      <span style={{ fontSize: '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: countdownHeat(seconds, theme), whiteSpace: 'nowrap' }}>
        {countdownLabel(seconds, t('common.due'), formatClock(departure.atMin))}
        {unit && <span style={timeUnitStyle({ compact: false, unit, baseFontSize: '0.68rem' })}>{t(`common.${unit}`)}</span>}
      </span>
    </span>
  );
}

