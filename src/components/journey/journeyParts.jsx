// Pieces shared by the journey list, the detail and the On trip view (#172, #173).
import React from 'react';
import { Footprints, Radio } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import { countdownHeat, countdownLabel, countdownUnit } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';

export const Live = ({ on }) => on && <Radio size={11} className="pulse" style={{ color: '#4CAF50', flexShrink: 0 }} />;

export const WalkChip = ({ minutes }) => {
  const { t } = useTranslation();
  return (
    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <Footprints size={11} />{minutes} {t('common.min')}
    </span>
  );
};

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
export function Countdown({ departure, state, first, nowMin, theme }) {
  const { t } = useTranslation();
  const seconds = Math.max(0, (departure.atMin - nowMin) * 60);
  const unit = countdownUnit(seconds);
  return (
    <span
      data-state={state}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 6px', borderRadius: 6,
        background: 'rgba(0, 0, 0, 0.14)', opacity: state === 'missed' ? 0.45 : 1,
        outline: state === 'next' ? '1px solid var(--accent-ui)' : 'none',
      }}
    >
      <Live on={departure.live} />
      <span style={{ fontSize: '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: countdownHeat(seconds, theme), whiteSpace: 'nowrap' }}>
        {first && unit ? `${t('journey.inPrefix')} ` : ''}{countdownLabel(seconds, t('common.due'))}
        {unit && <span style={timeUnitStyle({ compact: false, unit, baseFontSize: '0.68rem' })}>{t(`common.${unit}`)}</span>}
      </span>
    </span>
  );
}

