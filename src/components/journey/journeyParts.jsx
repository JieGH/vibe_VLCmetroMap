// Pieces shared by the journey list, the detail and the On trip view (#172, #173).
import React from 'react';
import { PersonStanding, Radio } from 'lucide-react';
import { EntrySign, ExitSign } from './EntryExitSigns';
import { MetroMark, EmtMark } from '../ModeMarks';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import { countdownHeat, countdownLabel, countdownUnit } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';
import { quiet } from './journeyStyles';
import { formatClock } from '../../services/journeyPlanner/journeyShape';

export const Live = ({ on }) => on && <Radio size={11} className="pulse" style={{ color: '#4CAF50', flexShrink: 0 }} />;

export const WalkChip = ({ minutes }) => {
  const { t } = useTranslation();
  return (
    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <PersonStanding size={11} />{minutes} {t('common.min')}
    </span>
  );
};

// The filled walk tile that opens a Walk step.
export const WalkTile = () => (
  <span aria-hidden="true" data-testid="walk-tile" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, background: 'color-mix(in srgb, var(--text-primary) 14%, transparent)', color: 'var(--text-primary)', flexShrink: 0 }}>
    <PersonStanding size={15} />
  </span>
);

export const PlaceMark = ({ place }) => (place.kind === 'station' ? <MetroMark /> : place.kind === 'busStop' ? <EmtMark /> : null);

// A translated sentence with the place's mode mark inline before its name: "Walk to [m] Ayora".
export function PlaceText({ i18nKey, vars, param, place }) {
  const { t } = useTranslation();
  const [before, after] = t(i18nKey, { ...vars, [param]: '\u0001' }).split('\u0001');
  return <>{before}<PlaceMark place={place} /> {place.name}{after}</>;
}

// Quiet sub-rows inside a Walk step: the platform walk into a station, the way out of one.
export function WalkSubRows({ leg }) {
  const { t } = useTranslation();
  const row = { ...quiet, display: 'flex', alignItems: 'center', gap: 6 };
  return (
    <>
      {leg.from.kind === 'station' && <div data-testid="walk-leave-station" style={row}><ExitSign size={14} />{t('journey.leaveStation')}</div>}
      {leg.to.kind === 'station' && leg.platformMin > 0 && <div data-testid="walk-platform" style={row}><EntrySign size={14} />{t('journey.goToPlatform', { n: leg.platformMin })}</div>}
    </>
  );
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

// The existing departure look: heat colour, number, unit; Radio marks a live value.
// `also`: a following departure in the same chip ("in 12 · 32 min"); the first unit shows only when the two differ.
export function Countdown({ departure, also, state, first, nowMin, theme }) {
  const { t } = useTranslation();
  const seconds = Math.max(0, (departure.atMin - nowMin) * 60);
  const unit = countdownUnit(seconds);
  const alsoSeconds = also ? Math.max(0, (also.atMin - nowMin) * 60) : null;
  const alsoUnit = also && countdownUnit(alsoSeconds);
  const unitText = (u) => u && <span style={timeUnitStyle({ compact: false, unit: u, baseFontSize: '0.68rem' })}>{t(`common.${u}`)}</span>;
  return (
    <span
      data-state={state}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 6px', borderRadius: 6,
        background: theme === 'light' ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.18)', opacity: state === 'missed' ? 0.45 : 1,
      }}
    >
      <Live on={departure.live} />
      <span style={{ fontSize: '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: countdownHeat(seconds, theme), whiteSpace: 'nowrap' }}>
        {first && unit ? `${t('journey.inPrefix')} ` : ''}{countdownLabel(seconds, t('common.due'))}
        {unit !== alsoUnit && unitText(unit)}
        {also && <span data-testid="next-departure" style={{ color: countdownHeat(alsoSeconds, theme) }}> · {countdownLabel(alsoSeconds, t('common.due'))}{unitText(alsoUnit)}</span>}
      </span>
    </span>
  );
}

