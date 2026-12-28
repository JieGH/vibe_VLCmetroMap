// Renfe Station board (#216, #232; ADR-0020 decisions 12, 13, 16, ADR-0021 decision 3): the BusStopBoard sheet with Departures, Arrivals and Timetable tabs (ADR-0032)
// with Get me here (#233 timetable, #234 journey), without its EMT parts. Rows come from the bundled timetable at once; the live delay and the platform fill in when they arrive.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill } from './StationPanel';
import { BoardHead } from './ArrivalsTableParts';
import TrainRow from './TrainRow';
import { useWindowLayout } from '../utils/useWindowLayout';
import WaveDots from './WaveDots';
import RenfeLineBadge from './RenfeLineBadge';
import { RenfeMark } from './ModeMarks';
import { adifBadge } from '../utils/adifOperator';
import StationTimetable from './StationTimetable';
import { renfeRawId } from '../utils/renfeTrainNumber';
import { useRenfeBoard } from '../utils/useRenfeBoard';
import { serviceMs } from '../utils/renfeBoardTime';
import { isCancelledAdifRow } from '../services/renfeBoard';
import { madridDay } from '../services/adifBoardService';
import { useAdifRows } from '../utils/useAdifRows';
import { allTrainsOn } from '../utils/allTrainsSwitch';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { renfeRouteOn } from '../utils/renfeRouteSwitch';
import GetMeHereButton from './journey/GetMeHereButton';
import JourneyUI from './journey/JourneyUI';
import { reportUsage } from '../utils/telemetry';
import { useGetMeHere } from './journey/useGetMeHere';
import { sidePanelStyle } from '../utils/layout';

const TABS = [['departures', 'flights.departures'], ['arrivals', 'flights.arrivals'], ['timetable', 'stationPanel.tabTimetable']];
const NOTE_STYLE = { padding: '10px 16px', textAlign: 'center', fontSize: '.78rem', color: 'var(--text-secondary)', margin: 0 };

// The long train names break on two lines inside their badge (ADR-0030); every other product, known or not, stays on one.
const TWO_LINES = { Euromed: 'Euro/med', Intercity: 'Inter/city', Regional: 'Regio/nal' };

// Operator-coloured badge with the train name; an unknown operator keeps the grey one. The dark-theme outline is a box-shadow, so the badge keeps its size.
// min-height, not height: the text is in rem and grows with the Font size. A screen reader hears the whole word from the hidden span, not the halves.
const AdifBadge = ({ row, theme }) => {
  const { text, colour } = adifBadge(row);
  const split = TWO_LINES[text]?.split('/');
  const outline = row.company === 'Renfe' && theme === 'dark' ? '0 0 0 1px rgba(255,255,255,.55)' : undefined;
  const look = colour ? { background: colour, color: '#fff', boxShadow: outline } : { background: 'var(--bg-hover)', color: 'var(--text-primary)' };
  return (
    <span className="station-line-badge" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 24, minHeight: split ? 26 : 24, padding: split ? '0 5px' : '0 6px', boxSizing: 'border-box', borderRadius: 8, fontSize: split ? '.68rem' : '.7rem', fontWeight: 800, lineHeight: 1, textAlign: 'center', ...look }}>
      {split ? <><span aria-hidden="true">{split[0]}<br />{split[1]}</span><span className="visually-hidden">{text}</span></> : text}
    </span>
  );
};

// Every list of the board is one table; the caller gives the rows. Each child is a tbody of its own, so the faint tint of every second row (BoardRow.css) does not depend on the Tomorrow line.
const BoardTable = ({ t, top, name, testId, arrivals, children }) => (
  <table className="station-arrivals-table board-table" data-testid={testId} style={{ borderCollapse: 'collapse', fontSize: '.98rem' }}>
    <caption className="visually-hidden">{t(arrivals ? 'renfe.arrivalsCaption' : 'renfe.departuresCaption', { station: name })}</caption>
    <BoardHead top={top} labels={[t(arrivals ? 'flights.from' : 'stationPanel.towards'), t('renfe.platformHead'), t('flights.time')]} />
    {React.Children.map(children, (c) => <tbody>{c}</tbody>)}
  </table>
);

// Before the first train of the next calendar day in Madrid.
const TomorrowRow = ({ t }) => <tr><th colSpan={3} scope="colgroup" style={{ padding: '6px 10px 2px', textAlign: 'left', fontSize: '.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{t('renfe.tomorrow')}</th></tr>;

// Rows of the live Adif board: C rows keep the line chip, every other train gets a badge in its operator's colour. Rows are not tappable.
const AdifTable = ({ rows: all, now, seenAt, liveNumbers, cancelled, theme, t, top, name, arrivals }) => {
  const today = madridDay(now);
  // A Cancelled Train leaves at its scheduled time, however late Adif would have shown it.
  const rows = all.filter((r) => !(isCancelledAdifRow(r, cancelled, now) && r.scheduledMs < now));
  const tomorrowAt = rows.findIndex((r) => r.day > today); // the first train of the next calendar day in Madrid
  return (
    <BoardTable t={t} top={top} name={name} arrivals={arrivals} testId="adif-table">
      {rows.map((r, i) => {
        // Adif proves liveness for intermediate stops; for Cercanías Renfe's own feeds (liveNumbers) say whether the train is tracked.
        const off = isCancelledAdifRow(r, cancelled, now);
        const live = { isLive: Boolean(r.isLive || liveNumbers.has(r.number) || liveNumbers.has(r.technicalNumber)), seenAt };
        return (
          <React.Fragment key={r.key}>
          {i === tomorrowAt && <TomorrowRow t={t} />}
          <TrainRow rowKey={r.key} nodeKey={`${r.line}|${r.product}|${r.company}|${theme}`} destination={r.destination} shortName={r.shortName} number={r.number} platform={r.sector && r.platform && r.platform !== 'BUS' ? r.platform + r.sector : r.platform} note={r.note} scheduledMs={r.scheduledMs} delayMin={r.delayMin} cancelled={off} live={live} now={now} arrival={arrivals}
            node={r.line ? <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} /> : <AdifBadge row={r} theme={theme} />} />
          </React.Fragment>
        );
      })}
    </BoardTable>
  );
};

export const RenfeStationBoard = ({ station, theme = 'dark', onClose, userLocation, getFix, liveFixChannel, onJourneyOverlayChange, onJourneyOpenChange }) => {
  const { t } = useTranslation();
  const { landscape, sideways } = useWindowLayout();
  const [isExpanded, setIsExpanded] = useState(Boolean(station.expanded));
  useEffect(() => { if (station.expanded) setIsExpanded(true); }, [station]); // a quick button taps again: the board stays mounted for the same station, so it expands again
  const journeySheet = useJourneySheet({ landscape, isExpanded, setIsExpanded, onOverlayChange: onJourneyOverlayChange, onClose });
  const guardRef = useRef(journeySheet.guard); // Escape reads the latest guard (the trip may have started since)
  guardRef.current = journeySheet.guard;
  const cardRef = useRef(null);
  const { handleProps, cardStyle: dragStyle, isDragging, isDismissing, triggerDismiss } = useDragToDismiss({
    cardRef, onDismiss: onClose, onExpand: () => setIsExpanded(true),
    isExpanded, allowUpward: !sideways, ...journeySheet.dragProps, enabled: Boolean(station), landscape, threshold: 70,
  });

  const wasExpanded = useRef(false); // size before Timetable opened
  const [view, setView] = useState('departures'); // opens on Departures per station (the board remounts per station)
  const arrivals = view === 'arrivals';
  const stationId = renfeRawId(station.id);
  // Timetable opens the panel; leaving it restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      if (v === 'timetable') { reportUsage('feature_open', { feature: 'timetable', name: station.name ?? null }); wasExpanded.current = isExpanded; setIsExpanded(true); } else if (view === 'timetable') setIsExpanded(wasExpanded.current);
    }
    setView(v);
  };
  // All-trains Board (#269): the Adif rows replace the Cercanías rows; without a board the Cercanías rows stay (ADR-0024 decision 10),
  // with the bundled long-distance trains beside them (#465, ADR-0032).
  const allTrains = Boolean(station.allTrains) && allTrainsOn();
  const adif = useAdifRows(stationId, allTrains, arrivals);
  const silent = !adif.rows && (adif.stalled || adif.failed);
  const { rows: byNewTime, nowSec, cancelled, longDistanceEnded } = useRenfeBoard(stationId, station.lines, arrivals, silent);
  // The board lists trains by the time on the ticket (ADR-0030); the hook's order is by new time, which the connecting trains and the journey planner need.
  const rows = useMemo(() => byNewTime && [...byNewTime].sort((x, y) => x.scheduledMin - y.scheduledMin), [byNewTime]);
  const liveNumbers = useMemo(() => new Set((rows ?? []).filter((r) => r.live).flatMap((r) => r.numbers ?? [])), [rows]);
  // Service-day minutes past 1440 are the next calendar day, and after midnight so is the clock: the Tomorrow line compares calendar days, as the Adif table does.
  const tomorrowAt = allTrains && rows ? rows.findIndex((r) => Math.floor(r.scheduledMin / 1440) > Math.floor(nowSec / 86400)) : -1;
  const pill = <ViewPill view={view} onChange={changeView} t={t} tabs={TABS} />;
  // Switching tabs shows a new list: start at the top so the pill stays in view (like StationPanel).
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
        position: 'absolute', zIndex: 30, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 'var(--radius)',
        ...(landscape
          ? sidePanelStyle({ isExpanded, sideways })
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
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 12px', padding: !landscape ? '2px 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)' }}
        {...(!landscape ? handleProps : {})}
      >
        <RenfeMark size={34} data-testid="station-header-icon" style={{ marginRight: -2 }} />{/* 10 px to the name, as in the Metro sheet; the header's gap is 12 */}
        {/* As wide as the longest word of the name, then it grows: when that does not fit, the buttons go to a second line and no word breaks. */}
        <div style={{ minWidth: 0, width: 'min-content', display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 auto', overflow: 'hidden' }}>
          <h2 style={{ fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: 0, margin: 0, overflowWrap: 'break-word' }}>
            {station.name}
          </h2>
          <div className="station-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 5, width: 0, minWidth: '100%', overflowX: 'auto', scrollbarWidth: 'none' }}>
            {(station.lines ?? []).map((l) => <RenfeLineBadge key={l} line={l} size={20} style={{ fontSize: '.72rem' }} />)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0, marginLeft: 'auto' }}>
          {journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsExpanded((v) => !v); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-expand pressable"
            aria-label={isExpanded ? t('stationPanel.collapsePanelAria') : t('stationPanel.expandPanelAria')}
            title={isExpanded ? t('stationPanel.minimizeTitle') : t('stationPanel.maximizeTitle')}
          >
            {isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button
            onClick={() => journeySheet.guard(triggerDismiss)}
            onPointerDown={(e) => e.stopPropagation()}
            className="station-panel-close pressable"
            aria-label={t('stationPanel.closeAria')}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {journey.open && journeyDestination ? (
        <JourneyUI origin={journey.origin} destination={journeyDestination} theme={theme} fixChannel={liveFixChannel} onOverlayChange={journeySheet.onOverlay} goSignal={journeySheet.goSignal} tripSheet={{ kind: 'renfe', key: journey.sheetKey, object: station }} onBack={() => { journey.close(); setIsExpanded(false); }} failure={journey.failure} onRetry={journey.retry} onOpenSettings={journey.openSettings} />
      ) : (
      <div ref={bodyRef} className="station-panel-body" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '0 10px 8px' }}>
        {view === 'timetable' ? (
          <StationTimetable key={stationId} kind="renfe" stopId={stationId} lineIds={station.lines ?? []} now={Date.now()} pill={pill} />
        ) : (
          <>
        <div ref={pillRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          {pill}
        </div>
        {adif.rows ? (
          <>
            <AdifTable rows={adif.rows} now={adif.now} seenAt={adif.seenAt} liveNumbers={liveNumbers} cancelled={cancelled} theme={theme} t={t} top={pillHeight} name={station.name} arrivals={arrivals} />
            <p data-testid="adif-footnote" style={NOTE_STYLE}>{t('renfe.adifFootnote')}</p>
          </>
        ) : (
          <>
        {(rows === null && !adif.failed) || (adif.waiting && !(adif.stalled && rows?.length)) ? (
          <p data-testid="arrivals-loading" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}><WaveDots size={6} /></p>
        ) : !rows?.length ? (
          adif.failed ? null : <p data-testid="no-live-arrivals" style={{ padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 }}>{t(arrivals ? 'renfe.noArrivals' : 'stationPanel.serviceEnded')}</p>
        ) : (
          <BoardTable t={t} top={pillHeight} name={station.name} arrivals={arrivals}>
            {/* A row with no line is a bundled long-distance train: operator badge and number, no live mark. */}
            {rows.map((r, i) => (
              <React.Fragment key={r.key}>
              {i === tomorrowAt && <TomorrowRow t={t} />}
              <TrainRow rowKey={r.key} nodeKey={`${r.line}|${r.product}|${theme}`} node={r.line ? <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} /> : <AdifBadge row={r} theme={theme} />}
                destination={r.destination} number={r.line ? undefined : r.number} platform={r.platform}
                scheduledMs={serviceMs(r.scheduledMin)} delayMin={r.delayMin} cancelled={r.cancelled} live={r.line ? { isLive: r.live } : undefined} now={serviceMs(nowSec / 60)} arrival={arrivals} />
              </React.Fragment>
            ))}
          </BoardTable>
        )}
        {adif.failed && <p data-testid="adif-unavailable" style={NOTE_STYLE}>{t(longDistanceEnded ? 'renfe.adifUnavailableEnded' : 'renfe.adifUnavailable')}</p>}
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
