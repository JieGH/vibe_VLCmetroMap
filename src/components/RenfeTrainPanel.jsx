// Tap panel of a live Renfe train (#218): destination, next station with its ETA, delay and platform. A compact card; the
// next-station row comes from the same board data as the station board (useRenfeBoard), so it works from the bundled timetable
// and the live delay alike. The panel reads its train from the latest poll (`trains`) by tripId; when the train
// leaves the feed it keeps the last data, faded.
import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';
import stations from '../data/renfe/stations.json';
import { trainNumber, renfeRawId } from '../utils/renfeTrainNumber';
import { useRenfeBoard } from '../utils/useRenfeBoard';
import { showsClock, CANCELLED_NAME_STYLE, cancelledWordStyle } from '../utils/countdownHeat';
import { formatClock } from '../services/journeyPlanner/journeyShape';
import { trainMarkerProps, delayMinutes } from '../utils/renfeTrains';

const nameOf = new Map(stations.map((s) => [s.id, s.name]));

export const RenfeTrainPanel = ({ tripId, trains, theme = 'dark', onClose }) => {
  const { t } = useTranslation();
  const found = trains.find((x) => x.tripId === tripId);
  const last = useRef(found);
  if (found) last.current = found;
  const train = found ?? last.current;
  const nextId = train?.nextStop ? renfeRawId(train.nextStop) : '';
  const { rows, nowSec, cancelled } = useRenfeBoard(nextId, [train?.line].filter(Boolean));
  const number = trainNumber(tripId);
  const off = Boolean(cancelled?.has(trainNumber(tripId))); // a Cancelled Train (#287): the word replaces the time, delay and live wording
  const row = rows?.find((r) => r.numbers?.includes(number));
  const p = train ? trainMarkerProps(train, Date.now()) : null;
  const delayMin = row?.live ? row.delayMin : delayMinutes(train?.delaySec);
  const platform = row?.platform ?? train?.platform;
  const dueMin = row ? Math.max(0, Math.ceil((row.min * 60 - nowSec) / 60)) : null;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!train) return null;
  return (
    <aside
      className="glass-panel station-panel renfe-train-panel"
      aria-label={t('renfe.train.aria', { line: p.label })}
      style={{ position: 'absolute', zIndex: 30, left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', borderRadius: 16, padding: '12px 16px', display: 'flex', gap: 12, alignItems: 'center', maxWidth: 420, opacity: found && !p.faded ? 1 : 0.6 }}
    >
      <span className="station-line-badge" style={{ background: p.color, color: p.darkText ? '#1a1a1a' : '#fff', fontWeight: 900, borderRadius: 8, minWidth: 34, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px', flexShrink: 0 }}>{p.label}</span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {row?.destination && <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(off && CANCELLED_NAME_STYLE) }}>{t('renfe.train.towards', { destination: row.destination })}</div>}
        {off && <div style={cancelledWordStyle(theme)}>{t('renfe.cancelled')}</div>}
        {!off && train.nextStop && (
          <div style={{ fontSize: '.85rem' }}>
            {t('renfe.train.next')}: {nameOf.get(nextId) ?? nextId}{dueMin != null && ` · ${dueMin === 0 ? t('renfe.train.due') : showsClock(dueMin * 60) ? formatClock(row.min) : `${dueMin} min`}`}
          </div>
        )}
        {!off && <div style={{ fontSize: '.75rem', color: 'var(--text-secondary)' }}>
          {delayMin > 0 ? t('renfe.delayed', { min: delayMin }) : t('renfe.train.onTime')}
          {platform && ` · ${t('renfe.platform', { platform })}`}
        </div>}
      </div>
      <button type="button" onClick={onClose} className="station-panel-close pressable" aria-label={t('stationPanel.closeAria')}
        style={{ width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none', background: 'var(--bg-hover)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <X size={16} />
      </button>
    </aside>
  );
};

export default RenfeTrainPanel;
