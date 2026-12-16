// Renfe Station board (#216, ADR-0020 decisions 12, 13, 16): the BusStopBoard sheet and table without its journey, EMT and
// timetable-tab parts. Rows come from the bundled timetable at once; the live delay and the platform fill in when they arrive.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT } from './StationPanel';
import { useIsLandscape } from '../utils/useIsLandscape';
import WaveDots from './WaveDots';
import { RENFE_COLORS } from '../utils/renfeMapLayers';
import { renfeBoardRows } from '../services/renfeBoard';
import { fetchRenfeTrains, fetchRenfeSalidas, RENFE_CACHE_TTL_MS } from '../services/renfeLiveService';
import { loadRenfeTimetable } from '../services/stationTimetableData';

const ROW_HEIGHT_PX = 41; // as BusStopBoard
const DARK_TEXT_LINES = new Set(['C1', 'C2']); // light line colours
const LineBadge = ({ line, size, style }) => (
  <span
    className="station-line-badge"
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...busBadgeBox(size), borderRadius: size > 20 ? 8 : 5,
      background: RENFE_COLORS[line] ?? '#666', color: DARK_TEXT_LINES.has(line) ? '#1a1a1a' : '#fff', fontWeight: 900, lineHeight: 1, flexShrink: 0, ...style,
    }}
  >
    {line}
  </span>
);

export const RenfeStationBoard = ({ station, theme = 'dark', onClose }) => {
  const { t } = useTranslation();
  const landscape = useIsLandscape();
  const [isExpanded, setIsExpanded] = useState(false);
  const cardRef = useRef(null);
  const { handleProps, cardStyle: dragStyle, isDragging, isDismissing, triggerDismiss } = useDragToDismiss({
    cardRef, onDismiss: onClose, onExpand: () => setIsExpanded(true), onCollapse: () => setIsExpanded(false),
    isExpanded, enabled: Boolean(station), landscape, threshold: 70,
  });

  const stationId = station.id.replace('renfe:', '');
  const lineKey = (station.lines ?? []).join(',');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);

  // Each source lands on its own. Failures leave the empty answer, so rows stay "scheduled" with no error UI (decision 16).
  const [timetable, setTimetable] = useState(null);
  useEffect(() => {
    let alive = true;
    loadRenfeTimetable(lineKey ? lineKey.split(',') : []).then((d) => { if (alive) setTimetable(d); }).catch(() => {});
    return () => { alive = false; };
  }, [lineKey]);
  const [live, setLive] = useState({ trains: [], salidas: [] });
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetchRenfeTrains().then((trains) => alive && setLive((p) => ({ ...p, trains })));
      fetchRenfeSalidas(stationId).then((salidas) => alive && setLive((p) => ({ ...p, salidas })));
    };
    load();
    const id = setInterval(load, RENFE_CACHE_TTL_MS); // only while the board is open
    return () => { alive = false; clearInterval(id); };
  }, [stationId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      triggerDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [triggerDismiss]);

  const rows = useMemo(
    () => (timetable ? renfeBoardRows({ timetable, stationId, now: new Date(now), trains: live.trains, salidas: live.salidas }) : null),
    [timetable, stationId, now, live],
  );
  const nowDate = new Date(now);
  const nowSec = ((nowDate.getHours() < 4 ? nowDate.getHours() + 24 : nowDate.getHours()) * 60 + nowDate.getMinutes()) * 60 + nowDate.getSeconds();

  return (
    <aside
      ref={cardRef}
      className="glass-panel station-panel bus-stop-board"
      data-dismissing={isDismissing ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      {...handleProps}
      aria-label={t('renfe.stationAria', { name: station.name })}
      data-landscape={landscape ? 'true' : 'false'}
      style={{
        position: 'absolute', zIndex: 30, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16,
        ...(landscape
          ? {
              top: 'calc(84px + env(safe-area-inset-top, 0px))', right: 16,
              maxHeight: 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))',
              height: isExpanded ? 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))' : 'auto',
              width: isExpanded ? 'min(820px, 68vw)' : 'min(380px, 34vw)',
              transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }
          : {
              left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
              maxHeight: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              height: isExpanded ? EXPANDED_SHEET_HEIGHT : COLLAPSED_SHEET_HEIGHT,
              transition: isDragging ? 'none' : 'max-height 0.36s cubic-bezier(0.32, 0.72, 0, 1), height 0.36s cubic-bezier(0.32, 0.72, 0, 1), transform 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
            }),
        ...dragStyle,
        ...(isDismissing && { animation: 'none' }),
      }}
    >
      {!landscape && (
        <div className="sheet-drag-handle-wrap" data-testid="station-drag-handle" data-drag-surface="true" style={{ padding: '6px 0 2px' }} {...handleProps}>
          <div className="sheet-drag-handle" />
        </div>
      )}
      <header
        className="station-panel-header"
        data-drag-surface="true"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)' }}
        {...(!landscape ? handleProps : {})}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, flex: 1, overflow: 'hidden' }}>
          <h2 style={{ fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: 0, margin: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' }}>
            {station.name}
          </h2>
          <div className="station-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 5, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {(station.lines ?? []).map((l) => <LineBadge key={l} line={l} size={20} style={{ fontSize: '.72rem' }} />)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsExpanded((v) => !v); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-expand pressable"
            aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
            title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
            style={{ width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none', background: isExpanded ? 'var(--accent-ui)' : 'var(--bg-hover)', color: isExpanded ? 'var(--bg-panel-solid)' : 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
          <button
            onClick={triggerDismiss}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
            style={{ width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none', background: 'var(--bg-hover)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="station-panel-body" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '0 10px 8px' }}>
        {rows === null ? (
          <p data-testid="arrivals-loading" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}><WaveDots size={6} /></p>
        ) : rows.length === 0 ? (
          <p data-testid="no-live-arrivals" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}>{t('stationPanel.serviceEnded')}</p>
        ) : (
          <table className="station-arrivals-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{t('stationPanel.laterArrivalsCaption', { station: station.name })}</caption>
            <thead>
              <tr style={{ fontSize: '.68rem', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', position: 'sticky', top: 0, background: 'var(--bg-panel-solid)', zIndex: 1 }}>
                <th scope="col" style={{ textAlign: 'left', padding: '4px 2px 3px 6px', fontWeight: 700 }}>{t('stationPanel.line')}</th>
                <th scope="col" style={{ textAlign: 'left', padding: '4px 6px 3px 2px', fontWeight: 700 }}>{t('stationPanel.towards')}</th>
                <th scope="col" style={{ textAlign: 'right', padding: '4px 6px 3px', fontWeight: 700 }}>{t('stationPanel.due')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const dueSec = Math.max(0, r.min * 60 - nowSec);
                const heat = countdownHeat(dueSec, theme);
                return (
                  <tr key={r.key} className="station-arrival-row" style={{ borderTop: '1px solid var(--border-color)', minHeight: ROW_HEIGHT_PX, height: ROW_HEIGHT_PX }}>
                    <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
                      <LineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} />
                    </td>
                    <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: '0.98rem', color: 'var(--text-primary)' }}>{r.destination}</div>
                      <div style={{ fontSize: '.7rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {r.live ? (r.delayMin > 0 ? t('renfe.delayed', { min: r.delayMin }) : null) : t('renfe.scheduled')}
                        {r.platform && `${r.live && r.delayMin <= 0 ? '' : ' · '}${t('renfe.platform', { platform: r.platform })}`}
                      </div>
                    </td>
                    <td className="station-arrival-due" style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700, fontSize: '1rem', fontVariantNumeric: 'tabular-nums', color: heat }}>
                      <span className="station-arrival-num">{countdownLabel(dueSec, t('common.due'))}</span>
                      {countdownUnit(dueSec) && <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 2, color: 'var(--text-secondary)' }}>{t(`common.${countdownUnit(dueSec)}`)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </aside>
  );
};

export default RenfeStationBoard;
