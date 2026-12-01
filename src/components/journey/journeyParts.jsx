// Pieces shared by the journey list, the detail and the On trip view (#172, #173).
import React from 'react';
import { Radio } from 'lucide-react';
import { TransferSign } from './EntryExitSigns';
import { MetroMark, EmtMark, WalkMark } from '../ModeMarks';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import { countdownHeat, countdownLabel, countdownUnit } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';
import { quiet } from './journeyStyles';
import { formatClock } from '../../services/journeyPlanner/journeyShape';

// Radio: real time. Yellow "!": a timetable time. Nothing when `on` is null: a walk, or a summary of departures that carry their own mark.
export function Live({ on }) {
  const { t } = useTranslation();
  if (on == null) return null;
  if (on) return <Radio size={11} className="pulse" style={{ color: '#4CAF50', flexShrink: 0 }} />;
  return (
    <svg data-testid="not-live" role="img" aria-label={t('journey.notLive')} viewBox="0 0 6 12" width={6} height={11} fill="none" strokeWidth="2.6" strokeLinecap="round" style={{ stroke: 'var(--entry-sign)', flexShrink: 0 }}>
      <path d="M3 1.5v5" /><path d="M3 10.4v.01" />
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

export const PlaceMark = ({ place }) => (place.kind === 'station' ? <MetroMark /> : place.kind === 'busStop' ? <EmtMark /> : null);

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
export const Badges = ({ leg }) => {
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
      {leg.lines.map((line) => (leg.mode === 'bus' ? <BusLineBadge key={line} line={line} size={size} /> : <MetroLineBadge key={line} line={line} size={size} />))}
    </span>
  );
};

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

// One departure as a row body: line badge, headsign (one line), clock time, countdown.
export function DepartureLine({ leg, d, nowMin, theme, state }) {
  const Badge = leg.mode === 'bus' ? BusLineBadge : MetroLineBadge;
  return (
    <>
      <Badge line={d.line ?? leg.lines[0]} />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.headsign ?? leg.headsign}</span>
      <span style={quiet}>{formatClock(d.atMin)}</span>
      <Countdown departure={d} nowMin={nowMin} theme={theme} state={state} />
    </>
  );
}

// The existing departure look: heat colour, number, unit; Radio marks a live value, a yellow "!" a timetable one.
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
        {countdownLabel(seconds, t('common.due'))}
        {unit && <span style={timeUnitStyle({ compact: false, unit, baseFontSize: '0.68rem' })}>{t(`common.${unit}`)}</span>}
      </span>
    </span>
  );
}

