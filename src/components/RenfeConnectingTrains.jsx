// Connecting Trains (#217): Renfe departures from the stations within the Metro walk radius, below the Metro section of the
// split view. Fed like RenfeStationBoard: the bundled timetable first, the live delay and platform fill in after.
import React, { useMemo } from 'react';
import { WalkMark } from './ModeMarks';
import { useTranslation } from '../i18n';
import { SPLIT_HEADER, splitHeaderBoxStyle, timeUnitStyle } from './splitStyles';
import { countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { RENFE_COLORS, RENFE_DARK_TEXT_LINES } from '../utils/renfeMapLayers';
import { renfeStationsNear } from '../utils/renfeStationsNear';
import { useRenfeBoard } from '../utils/useRenfeBoard';

const MAX_ROWS = 4;

const StationCard = ({ station, theme, compact }) => {
  const { t } = useTranslation();
  const stationId = station.id.replace('renfe:', '');
  const { rows: all, nowSec } = useRenfeBoard(stationId, station.lines);
  const rows = all ? all.slice(0, MAX_ROWS) : [];

  return (
    <div data-testid="renfe-card" style={{ background: 'var(--bg-hover, rgba(255, 255, 255, 0.04))', borderRadius: 10, padding: '8px 10px', border: '1px solid var(--border-color, rgba(255, 255, 255, 0.1))', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span style={{ fontWeight: 700, fontSize: '0.82rem', lineHeight: 1.25, wordBreak: 'break-word', color: 'var(--text-primary)', flex: 1, minWidth: 0 }}>{station.name}</span>
        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          <WalkMark size={12} />
          {station.walkMin} min
        </span>
      </div>
      {rows.map((r) => {
        const dueSec = Math.max(0, r.min * 60 - nowSec);
        const unit = countdownUnit(dueSec);
        return (
          <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              className="station-line-badge"
              style={{ minWidth: 22, padding: '1px 3px', textAlign: 'center', borderRadius: 5, fontSize: '0.7rem', fontWeight: 900, lineHeight: 1.3, flexShrink: 0, background: RENFE_COLORS[r.line] ?? '#666', color: RENFE_DARK_TEXT_LINES.has(r.line) ? '#1a1a1a' : '#fff' }}
            >
              {r.line}
            </span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)' }}>{r.destination}</span>
            <span style={{ fontWeight: 700, fontSize: '0.86rem', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: countdownHeat(dueSec, theme) }}>
              {countdownLabel(dueSec, t('common.due'))}
              {unit && <span style={timeUnitStyle({ compact, unit, baseFontSize: '0.7rem' })}>{compact && unit === 'min' ? '′' : t(`common.${unit}`)}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export const RenfeConnectingTrains = ({ coords, theme = 'dark', compact = false }) => {
  const { t } = useTranslation();
  const stations = useMemo(() => (coords ? renfeStationsNear(coords) : []), [coords]);
  if (stations.length === 0) return null;
  return (
    <div className="renfe-connecting-trains" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
      <div data-drag-surface="true" style={splitHeaderBoxStyle(compact)}>
        <span style={{ fontSize: compact ? SPLIT_HEADER.titleFontSize : '0.74rem', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
          {t('renfe.connectingTrains')}
        </span>
      </div>
      {stations.map((s) => <StationCard key={s.id} station={s} theme={theme} compact={compact} />)}
    </div>
  );
};

export default RenfeConnectingTrains;
