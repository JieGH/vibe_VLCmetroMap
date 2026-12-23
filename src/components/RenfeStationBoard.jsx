// Renfe Station board (#216, #232; ADR-0020 decisions 12, 13, 16, ADR-0021 decision 3): the BusStopBoard sheet, table parts and Now/Timetable tabs
// with Get me here (#233 timetable, #234 journey), without its EMT parts. Rows come from the bundled timetable at once; the live delay and the platform fill in when they arrive.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill } from './StationPanel';
import { ArrivalsHead, ArrivalDueCell, ARRIVAL_ROW_HEIGHT_PX as ROW_HEIGHT_PX } from './ArrivalsTableParts';
import { clockAt, CANCELLED_NAME_STYLE } from '../utils/countdownHeat';
import { formatClock } from '../services/journeyPlanner/journeyShape';
import { useIsLandscape } from '../utils/useIsLandscape';
import WaveDots from './WaveDots';
import RenfeLineBadge from './RenfeLineBadge';
import { adifBadge } from '../utils/adifOperator';
import StationTimetable from './StationTimetable';
import { renfeRawId } from '../utils/renfeTrainNumber';
import { useRenfeBoard } from '../utils/useRenfeBoard';
import { isCancelledAdifRow } from '../services/renfeBoard';
import { isRowLive } from '../utils/liveRow';
import { madridDay } from '../services/adifBoardService';
import { useAdifRows } from '../utils/useAdifRows';
import { allTrainsOn } from '../utils/allTrainsSwitch';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { renfeRouteOn } from '../utils/renfeRouteSwitch';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import { useGetMeHere } from './journey/useGetMeHere';

const NOTE_STYLE = { padding: '10px 16px', textAlign: 'center', fontSize: '.78rem', color: 'var(--text-secondary)', margin: 0 };

// Operator-coloured badge with the train name; an unknown operator keeps the grey one. The dark-theme outline is a box-shadow, so the badge keeps its size.
const AdifBadge = ({ row, theme }) => {
  const { text, colour } = adifBadge(row);
  const outline = row.company === 'Renfe' && theme === 'dark' ? '0 0 0 1px rgba(255,255,255,.55)' : undefined;
  const look = colour ? { background: colour, color: '#fff', boxShadow: outline } : { background: 'var(--bg-hover)', color: 'var(--text-primary)' };
  return <span className="station-line-badge" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 24, height: 24, padding: '0 6px', boxSizing: 'border-box', borderRadius: 8, fontSize: '.7rem', fontWeight: 800, lineHeight: 1, ...look }}>{text}</span>;
};

// Rows of the live Adif board: C rows keep the line chip, every other train gets a badge in its operator's colour. Rows are not tappable.
const AdifTable = ({ rows: all, now, seenAt, liveNumbers, cancelled, theme, t, top, name }) => {
  const today = madridDay(now);
  // A Cancelled Train leaves at its scheduled time, however late Adif would have shown it.
  const rows = all.filter((r) => !(isCancelledAdifRow(r, cancelled, now) && r.scheduledMs < now));
  const tomorrowAt = rows.findIndex((r) => r.day > today); // the first train of the next calendar day in Madrid
  return (
  <table className="station-arrivals-table" data-testid="adif-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
    <caption className="visually-hidden">{t('stationPanel.laterArrivalsCaption', { station: name })}</caption>
    <ArrivalsHead t={t} top={top} />
    <tbody>
      {rows.map((r, i) => {
        const dueSec = Math.max(0, ((r.scheduledMs + r.delayMin * 60000) - now) / 1000);
        // Adif proves liveness for intermediate stops; for Cercanías Renfe's own feeds (liveNumbers) say whether the train is tracked.
        const off = isCancelledAdifRow(r, cancelled, now);
        const live = { isLive: Boolean(r.isLive || liveNumbers.has(r.number) || liveNumbers.has(r.technicalNumber)), seenAt };
        return (
          <React.Fragment key={r.key}>
          {i === tomorrowAt && <tr><th colSpan={3} scope="colgroup" style={{ padding: '6px 6px 2px', textAlign: 'left', fontSize: '.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{t('renfe.tomorrow')}</th></tr>}
          <tr className="station-arrival-row" style={{ borderTop: '1px solid var(--border-color)', minHeight: ROW_HEIGHT_PX, height: ROW_HEIGHT_PX }}>
            <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
              {r.line ? <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} /> : (
                <AdifBadge row={r} theme={theme} />
              )}
            </td>
            <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: '0.98rem', color: 'var(--text-primary)', ...(off && CANCELLED_NAME_STYLE) }}>{r.destination}</div>
              <div style={{ fontSize: '.7rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {off ? [clockAt(r.scheduledMs), r.number].join(' · ') : [clockAt(r.scheduledMs), r.number, r.delayMin > 0 ? t('renfe.delayed', { min: r.delayMin }) : !isRowLive(live, now) ? t('renfe.scheduled') : null, r.platform && t('renfe.platform', { platform: r.platform })].filter(Boolean).join(' · ')}
              </div>
              {r.note && <div style={{ fontSize: '.7rem', color: 'var(--text-secondary)', overflow: 'hidden', overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{r.note}</div>}
            </td>
            <ArrivalDueCell row={live} dueSec={dueSec} clock={clockAt(r.scheduledMs + r.delayMin * 60000)} theme={theme} now={now} t={t} cancelled={off} />
          </tr>
          </React.Fragment>
        );
      })}
    </tbody>
  </table>
  );
};

export const RenfeStationBoard = ({ station, theme = 'dark', onClose, userLocation, getFix, liveFixChannel, onJourneyOverlayChange, onJourneyOpenChange }) => {
  const { t } = useTranslation();
  const landscape = useIsLandscape();
  const [isExpanded, setIsExpanded] = useState(Boolean(station.expanded));
  useEffect(() => { if (station.expanded) setIsExpanded(true); }, [station]); // a quick button taps again: the board stays mounted for the same station, so it expands again
  const journeySheet = useJourneySheet({ landscape, isExpanded, setIsExpanded, onOverlayChange: onJourneyOverlayChange, onClose });
  const guardRef = useRef(journeySheet.guard); // Escape reads the latest guard (the trip may have started since)
  guardRef.current = journeySheet.guard;
  const cardRef = useRef(null);
  const { handleProps, cardStyle: dragStyle, isDragging, isDismissing, triggerDismiss } = useDragToDismiss({
    cardRef, onDismiss: onClose, onExpand: () => setIsExpanded(true), onCollapse: () => setIsExpanded(false),
    isExpanded, ...journeySheet.dragProps, enabled: Boolean(station), landscape, threshold: 70,
  });

  const wasExpanded = useRef(false); // size before Timetable opened
  const [view, setView] = useState('now'); // opens on Now per station (the board remounts per station)
  const stationId = renfeRawId(station.id);
  // Timetable opens the panel; Now restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { wasExpanded.current = isExpanded; setIsExpanded(true); } else setIsExpanded(wasExpanded.current);
    }
    setView(v);
  };
  const { rows, nowSec, cancelled } = useRenfeBoard(stationId, station.lines);
  const liveNumbers = useMemo(() => new Set((rows ?? []).filter((r) => r.live).flatMap((r) => r.numbers ?? [])), [rows]);
  // All-trains Board (#269): the Adif rows replace the Cercanías rows; without a board the Cercanías rows stay (ADR-0024 decision 6).
  const adif = useAdifRows(stationId, Boolean(station.allTrains) && allTrainsOn());
  // Switching Now/Timetable shows a new list: start at the top so the pill stays in view (like StationPanel).
  const bodyRef = useRef(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [view]);
  const stationCoords = station.coordinates;
  const routeOn = renfeRouteOn();
  const journeyDestination = useMemo(
    // A Renfe Station is a Destination with the Renfe switch (on by default, #239); with ?renfeRoute=0 the board still plans to a pin.
    () => (stationCoords ? { kind: routeOn ? 'station' : 'pin', id: station.id, name: station.name, coordinates: stationCoords, ...(routeOn && { network: 'renfe' }) } : null),
    [stationCoords, station.id, station.name, routeOn],
  );
  const journey = useGetMeHere(station.id, userLocation, getFix);
  const journeyIsOpen = journey.open;
  useEffect(() => {
    onJourneyOpenChange?.(journeyIsOpen);
    return () => onJourneyOpenChange?.(false);
  }, [journeyIsOpen, onJourneyOpenChange]);
  const pillRef = useRef(null);
  const [pillHeight, setPillHeight] = useState(0);
  useEffect(() => {
    const el = pillRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setPillHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      guardRef.current(triggerDismiss);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [triggerDismiss]);

  return (
    <>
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
        ...(journeySheet.height && { height: journeySheet.height, maxHeight: journeySheet.height }),
        ...(isDismissing && { animation: 'none' }),
      }}
    >
      {!landscape && (
        <div className="sheet-drag-handle-wrap" data-testid="station-drag-handle" data-drag-surface="true" style={{ padding: '6px 0 2px' }} onClick={journeySheet.handleClick} {...(journeySheet.snappable && { role: 'button', 'aria-label': t('journey.sheetToggle') })} {...handleProps}>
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
            {(station.lines ?? []).map((l) => <RenfeLineBadge key={l} line={l} size={20} style={{ fontSize: '.72rem' }} />)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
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
            onClick={() => journeySheet.guard(triggerDismiss)}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
            style={{ width: 32, height: 32, minWidth: 32, borderRadius: '50%', border: 'none', background: 'var(--bg-hover)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} onBack={() => { journey.close(); setIsExpanded(false); }} failure={journey.failure} onRetry={journey.retry} />
      ) : (
      <div ref={bodyRef} className="station-panel-body" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '0 10px 8px' }}>
        {view === 'timetable' ? (
          <StationTimetable key={stationId} kind="renfe" stopId={stationId} lineIds={station.lines ?? []} now={Date.now()} pill={<ViewPill view={view} onChange={changeView} t={t} />} />
        ) : (
          <>
        <div ref={pillRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          <ViewPill view={view} onChange={changeView} t={t} />
        </div>
        {adif.rows ? (
          <>
            <AdifTable rows={adif.rows} now={adif.now} seenAt={adif.seenAt} liveNumbers={liveNumbers} cancelled={cancelled} theme={theme} t={t} top={pillHeight} name={station.name} />
            <p data-testid="adif-footnote" style={NOTE_STYLE}>{t('renfe.adifFootnote')}</p>
          </>
        ) : (
          <>
        {adif.failed && <p data-testid="adif-unavailable" style={NOTE_STYLE}>{t('renfe.adifUnavailable')}</p>}
        {(rows === null && !adif.failed) || adif.waiting ? (
          <p data-testid="arrivals-loading" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}><WaveDots size={6} /></p>
        ) : !rows?.length ? (
          adif.failed ? null : <p data-testid="no-live-arrivals" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}>{t('stationPanel.serviceEnded')}</p>
        ) : (
          <table className="station-arrivals-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{t('stationPanel.laterArrivalsCaption', { station: station.name })}</caption>
            <ArrivalsHead t={t} top={pillHeight} />
            <tbody>
              {rows.map((r) => {
                const dueSec = Math.max(0, r.min * 60 - nowSec);
                return (
                  <tr key={r.key} className="station-arrival-row" style={{ borderTop: '1px solid var(--border-color)', minHeight: ROW_HEIGHT_PX, height: ROW_HEIGHT_PX }}>
                    <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
                      <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} />
                    </td>
                    <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: '0.98rem', color: 'var(--text-primary)', ...(r.cancelled && CANCELLED_NAME_STYLE) }}>{r.destination}</div>
                      <div style={{ fontSize: '.7rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.cancelled ? formatClock(r.scheduledMin) : r.live ? (r.delayMin > 0 ? t('renfe.delayed', { min: r.delayMin }) : null) : t('renfe.scheduled')}
                        {!r.cancelled && r.platform && `${r.live && r.delayMin <= 0 ? '' : ' · '}${t('renfe.platform', { platform: r.platform })}`}
                      </div>
                    </td>
                    <ArrivalDueCell row={{ isLive: r.live }} dueSec={dueSec} clock={formatClock(r.min)} theme={theme} now={Date.now()} t={t} cancelled={r.cancelled} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
          </>
        )}
          </>
        )}
      </div>
      )}
    </aside>
    {journeySheet.endDialog && <EndTripDialog {...journeySheet.endDialog} />}
    </>
  );
};

export default RenfeStationBoard;
