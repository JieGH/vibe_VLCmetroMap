// Pieces shared by the journey list, the detail and the On trip view (#172, #173).
import React from 'react';
import { PersonStanding, DoorStairwell, LogOut, Radio } from 'lucide-react';
import { MetroMark, EmtMark } from '../ModeMarks';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import { countdownHeat, countdownLabel, countdownUnit } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';
import { quiet } from './journeyStyles';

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
  <span aria-hidden="true" data-testid="walk-tile" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, background: 'var(--text-secondary)', color: '#fff', flexShrink: 0 }}>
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
      {leg.from.kind === 'station' && <div data-testid="walk-leave-station" style={row}><LogOut size={13} />{t('journey.leaveStation')}</div>}
      {leg.to.kind === 'station' && leg.platformMin > 0 && <div data-testid="walk-platform" style={row}><DoorStairwell size={13} />{t('journey.goToPlatform', { n: leg.platformMin })}</div>}
    </>
  );
}

export const Badges = ({ leg }) => (
  <span style={{ display: 'inline-flex', gap: 3 }}>
    {leg.lines.map((line) => (leg.mode === 'bus' ? <BusLineBadge key={line} line={line} /> : <MetroLineBadge key={line} line={line} />))}
  </span>
);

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

// The existing departure look: heat colour, number, unit; Radio marks a live value.
export function Countdown({ departure, state, first, nowMin, theme, big }) {
  const { t } = useTranslation();
  const seconds = Math.max(0, (departure.atMin - nowMin) * 60);
  const unit = countdownUnit(seconds);
  return (
    <span
      data-state={state}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: big ? '4px 8px' : '3px 6px', borderRadius: 6,
        background: 'rgba(0, 0, 0, 0.14)', opacity: state === 'missed' ? 0.45 : 1,
        outline: state === 'next' ? '1px solid var(--accent-ui)' : 'none',
      }}
    >
      <Live on={departure.live} />
      <span style={{ fontSize: big ? '1.3rem' : '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: countdownHeat(seconds, theme), whiteSpace: 'nowrap' }}>
        {first && unit ? `${t('journey.inPrefix')} ` : ''}{countdownLabel(seconds, t('common.due'))}
        {unit && <span style={timeUnitStyle({ compact: false, unit, baseFontSize: big ? '0.85rem' : '0.68rem' })}>{t(`common.${unit}`)}</span>}
      </span>
    </span>
  );
}

