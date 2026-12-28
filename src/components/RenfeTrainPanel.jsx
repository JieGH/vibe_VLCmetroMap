// Tap panel of a live Renfe train (#218): destination, next station with its ETA, delay and platform. A compact card; the
// next-station row comes from the same board data as the station board (useRenfeBoard), so it works from the bundled timetable
// and the live delay alike. The panel reads its train from the latest poll (`trains`) by tripId; when the train
// leaves the feed it keeps the last data, in quiet text, and says so.
import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useWindowLayout } from '../utils/useWindowLayout';
import { BOTTOM_SHEET_STYLE } from '../utils/layout';
import { useTranslation } from '../i18n';
import stations from '../data/renfe/stations.json';
import { trainNumber, renfeRawId } from '../utils/renfeTrainNumber';
import { useRenfeBoard } from '../utils/useRenfeBoard';
import { showsClock, CANCELLED_NAME_STYLE } from '../utils/countdownHeat';
import { formatClock } from '../services/journeyPlanner/journeyShape';
import { delayText, LATE_MIN } from '../utils/delay';
import { placeText } from '../utils/boardRoles';
import { Label } from './BoardRow';
import { trainMarkerProps, delayMinutes } from '../utils/renfeTrains';

const nameOf = new Map(stations.map((s) => [renfeRawId(s.id), s.name]));

export const RenfeTrainPanel = ({ tripId, trains, onClose }) => {
  const { t } = useTranslation();
  const { landscape } = useWindowLayout();
  const found = trains.find((x) => x.tripId === tripId);
  const last = useRef(found);
  if (found) last.current = found;
  const train = found ?? last.current;
  const nextId = train?.nextStop ? renfeRawId(train.nextStop) : '';
  const { rows, nowSec, cancelled } = useRenfeBoard(nextId, [train?.line].filter(Boolean));
  const number = trainNumber(tripId);
  const off = Boolean(cancelled?.has(number)); // a Cancelled Train (#287): the word replaces the time, delay and live wording
  const row = rows?.find((r) => r.numbers?.includes(number));
  const p = train ? trainMarkerProps(train, Date.now()) : null;
  const delayMin = row?.live ? row.delayMin : delayMinutes(train?.delaySec);
  const faded = !found || p?.faded; // the train left the feed or its place is old: quiet text and words, never opacity on text
  const platform = row?.platform ?? train?.platform;
  const dueMin = row ? Math.max(0, Math.round((row.min * 60 - nowSec) / 60)) : null;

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
      style={{
        position: 'absolute', zIndex: 30, display: 'flex', gap: 12, alignItems: 'center', maxWidth: 420,
        // An upright phone: a bottom sheet (#476). A wider window: a floating card.
        ...(landscape
          ? { left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', borderRadius: 'var(--radius)', padding: '12px 16px' }
          : { ...BOTTOM_SHEET_STYLE, padding: '12px 16px calc(13px + var(--sheet-gap))' /* 13: the bottom border it no longer has */ }),
      }}
    >
      <span className="station-line-badge" style={{ background: p.color, color: p.darkText ? '#1a1a1a' : '#fff', fontWeight: 900, borderRadius: 8, minWidth: 34, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px', flexShrink: 0 }}>{p.label}</span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, ...(faded && { color: 'var(--text-secondary)' }) }}>
        {row?.destination && <div style={{ fontWeight: 600, overflowWrap: 'anywhere', ...(off && CANCELLED_NAME_STYLE) }}>{t('renfe.train.towards', { destination: row.destination })}</div>}
        {off && <div><Label role="off">{t('renfe.cancelled')}</Label></div>}
        {!off && train.nextStop && (
          <div style={{ fontSize: '.85rem' }}>
            {t('renfe.train.next')}: {nameOf.get(nextId) ?? nextId}{dueMin != null && ` · ${dueMin === 0 ? t('renfe.train.due') : showsClock(dueMin * 60) ? formatClock(row.min) : `${dueMin} min`}`}
          </div>
        )}
        {!off && <div style={{ fontSize: '.75rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px' }}>
          {delayMin > 0 ? <span style={!faded && delayMin >= LATE_MIN ? { color: 'var(--status-change-text)', fontWeight: 800 } : undefined}>+{delayText(delayMin)}</span> : <span>{t('renfe.train.onTime')}</span>}
          {platform && <Label role={faded ? 'past' : 'place'}>{placeText(platform, t)}</Label>}
          {faded && <span>{t('renfe.train.old')}</span>}
        </div>}
      </div>
      <button type="button" onClick={onClose} className="station-panel-close pressable" aria-label={t('stationPanel.closeAria')}>
        <X size={18} />
      </button>
    </aside>
  );
};

export default RenfeTrainPanel;
