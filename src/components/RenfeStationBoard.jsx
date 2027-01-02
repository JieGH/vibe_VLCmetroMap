// Renfe Station board (#216, #232; ADR-0020 decisions 12, 13, 16, ADR-0021 decision 3): the BusStopBoard sheet with Departures, Arrivals and Timetable tabs (ADR-0032)
// with Get me here (#233 timetable, #234 journey), without its EMT parts. Rows come from the bundled timetable at once; the live delay and the platform fill in when they arrive.
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { useTranslation } from '../i18n';
import { COLLAPSED_SHEET_HEIGHT, EXPANDED_SHEET_HEIGHT, ViewPill } from './StationPanel';
import { BoardHead } from './ArrivalsTableParts';
import TrainRow from './TrainRow';
import { FeedDownLine } from './FeedDown';
import { useDeviceOffline } from '../utils/useFeedSeries';
import BoardRow from './BoardRow';
import BoardSearch, { OtherMatches } from './BoardSearch';
import { searchActive, trainMatches } from '../utils/boardSearch';
import { JOURNEY_BACK } from '../utils/androidBack';
import { useWindowLayout } from '../utils/useWindowLayout';
import WaveDots from './WaveDots';
import RenfeLineBadge from './RenfeLineBadge';
import { lineMarks, withRowLines, withStopNotices } from '../utils/operatorNotices';
import { useStopNotices, useTodayNotices } from '../services/useServiceStatus';
import { RenfeMark } from './ModeMarks';
import { adifBadge } from '../utils/adifOperator';
import StationTimetable, { TimetableSwitch, useLiveNotices } from './StationTimetable';
import BoardStatusButton from './BoardStatusButton';
import { formatMinutes, isExpired, listDays, serviceDayOf } from '../services/stationTimetable';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';
import { renfeRawId } from '../utils/renfeTrainNumber';
import { useRenfeBoard } from '../utils/useRenfeBoard';
import { serviceMs } from '../utils/renfeBoardTime';
import { isCancelledAdifRow, renfeTimetableRows } from '../services/renfeBoard';
import { madridDay } from '../services/adifBoardService';
import { useAdifRows } from '../utils/useAdifRows';
import { allTrainsOn } from '../utils/allTrainsSwitch';
import { useJourneySheet } from './journey/useJourneySheet';
import EndTripDialog from './journey/EndTripDialog';
import { renfeRouteOn } from '../utils/renfeRouteSwitch';
import GetMeHereButton from './journey/GetMeHereButton';
import SheetHandle, { keepTap } from './SheetHandle';
import JourneyUI from './journey/JourneyUI';
import { reportUsage } from '../utils/telemetry';
import { useGetMeHere } from './journey/useGetMeHere';
import { MESSAGE_STYLE, sidePanelStyle, BOTTOM_SHEET_STYLE } from '../utils/layout';
import './RenfeStationBoard.css';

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

// A Cancelled Train leaves at its scheduled time, however late Adif would have shown it.
const stillListed = (rows, cancelled, now) => rows.filter((r) => !(isCancelledAdifRow(r, cancelled, now) && r.scheduledMs < now));

// Rows of the live Adif board: C rows keep the line chip, every other train gets a badge in its operator's colour. Rows are not tappable.
const AdifTable = ({ rows, marks, now, seenAt, liveNumbers, cancelled, theme, t, top, name, arrivals }) => {
  const today = madridDay(now);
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
          <TrainRow rowKey={r.key} nodeKey={`${r.line}|${r.product}|${r.company}|${theme}|${marks[r.line]}`} destination={r.destination} shortName={r.shortName} number={r.number} platform={r.sector && r.platform && r.platform !== 'BUS' ? r.platform + r.sector : r.platform} note={r.note} scheduledMs={r.scheduledMs} delayMin={r.delayMin} cancelled={off} live={live} now={now} arrival={arrivals}
            node={r.line ? <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} mark={marks[r.line]} /> : <AdifBadge row={r} theme={theme} />} />
          </React.Fragment>
        );
      })}
    </BoardTable>
  );
};

const NoMatch = ({ t, query }) => <p role="status" style={MESSAGE_STYLE}>{t('renfe.noMatch', { q: query.trim() })}</p>;

// The plan of the Timetable tab (#466, ADR-0032): StationTimetable brings the controls, this the rows, their filter and the switch.
// Only a cancellation comes from live data: `cancelKey`, the numbers cancelled today.
const RenfeTimetable = ({ stationId, lines, allTrains, cancelKey, startArrivals, theme, name, pill, query }) => {
  const { t } = useTranslation();
  const now = Date.now();
  const [arrivals, setArrivals] = useState(startArrivals);
  const [data, setData] = useState(null);
  const lineKey = lines.join(',');
  useEffect(() => {
    let alive = true;
    Promise.all([loadRenfeTimetable(lineKey ? lineKey.split(',') : []), allTrains ? loadRenfeLongDistance() : null]).then(
      ([timetable, avld]) => { if (alive) setData({ timetable, lastDay: avld?.lastDay, longDistance: avld?.stations[stationId] && { first: avld.first, rows: avld.stations[stationId] } }); },
      () => { if (alive) setData('error'); },
    );
    return () => { alive = false; };
  }, [stationId, lineKey, allTrains]);
  const loaded = data && data !== 'error' ? data : null;
  const longDistance = loaded?.longDistance;
  const serviceDay = serviceDayOf(new Date(now)).key;
  const days = useMemo(() => (loaded ? listDays(loaded.timetable.calendar, new Date(now)) : []), [loaded, serviceDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const allRows = useMemo(() => {
    const cache = new Map();
    const cancelled = new Set(cancelKey.split(',').filter(Boolean));
    return (dayKey) => {
      if (!cache.has(dayKey)) cache.set(dayKey, renfeTimetableRows({ timetable: loaded.timetable, stationId, dayKey, arrivals, longDistance, cancelled: dayKey === serviceDay ? cancelled : undefined }));
      return cache.get(dayKey);
    };
  }, [loaded, stationId, arrivals, longDistance, serviceDay, cancelKey]);
  const rows = useMemo(() => {
    const cache = new Map();
    return (dayKey) => {
      if (!cache.has(dayKey)) cache.set(dayKey, allRows(dayKey).filter((r) => trainMatches(r, query)));
      return cache.get(dayKey);
    };
  }, [allRows, query]);
  const products = useMemo(() => [...new Set(longDistance?.rows.map((r) => r.product))].sort(), [longDistance]);
  const badge = useCallback((key) => (lines.includes(key)
    ? <RenfeLineBadge line={key} size={24} style={{ fontSize: '.78rem' }} />
    : <AdifBadge row={{ product: key, company: 'Renfe' }} theme={theme} />), [lineKey, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = [t(arrivals ? 'flights.from' : 'stationPanel.towards'), t('flights.time')];
  const list = useCallback((dayKey, shown, lastSet) => {
    const ended = Boolean(longDistance) && dayKey > loaded.lastDay;
    return (
      <>
        {shown.length > 0 ? (
          <table className="station-arrivals-table board-table" style={{ borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{t(arrivals ? 'renfe.arrivalsCaption' : 'renfe.departuresCaption', { station: name })}</caption>
            <colgroup><col /><col style={{ width: 0 }} /><col style={{ width: '4.9rem' }} /></colgroup>
            {/* The visible heading line is in the bar above, with the switch. */}
            <thead><tr><th scope="col" style={{ padding: 0 }}><span className="visually-hidden">{head[0]}</span></th><th aria-hidden="true" style={{ padding: 0 }} /><th scope="col" style={{ padding: 0 }}><span className="visually-hidden">{head[1]}</span></th></tr></thead>
            {shown.map((r, i) => {
              const clock = <>{formatMinutes(r.min)}{r.min >= 1440 && <sup style={{ fontSize: '.62em', marginLeft: 2 }}>+1</sup>}</>;
              return (
                <tbody key={r.key ?? `${r.line}-${r.number}-${r.min}-${i}`} data-tt-row={i}>
                  <BoardRow node={badge(r.line)} name={r.shortName ?? r.destination} fullName={r.destination} number={r.number} cancelled={r.cancelled}
                    labels={r.cancelled ? [{ role: 'off', text: t('renfe.cancelled') }] : []}
                    time={{ big: lastSet?.has(r) ? <><span data-last style={{ color: 'var(--last-departure)' }}>{clock}</span><span className="visually-hidden"> {t('stationPanel.ttLastOne')}</span></> : clock }} />
                </tbody>
              );
            })}
          </table>
        ) : query ? <NoMatch t={t} query={query} />
          : !ended && <p style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)' }}>{t('stationPanel.ttNoMore')}</p>}
        {longDistance && <p data-testid="tt-note" style={NOTE_STYLE}>{ended && `${t('renfe.ttNotKnown')} `}{t('renfe.ttRenfeOnly')}</p>}
      </>
    );
  }, [loaded, longDistance, arrivals, name, badge, t, query]); // eslint-disable-line react-hooks/exhaustive-deps

  let message = null;
  if (data === 'error') message = t('stationPanel.ttLoadError');
  else if (!loaded) message = t('stationPanel.ttLoading');
  else if (isExpired(loaded.timetable.calendar, new Date(now))) message = t('stationPanel.ttExpired');

  const heading = <TimetableSwitch arrivals={arrivals} onChange={setArrivals} />;

  return (
    <StationTimetable now={now} name={name} pill={pill} plan={{ network: 'renfe', place: stationId, lines, days, message, rows, allRows, filters: [...lines, ...products], badge, list, listKey: `${arrivals}|${query}`, heading, back: JOURNEY_BACK }} />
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
  const lastList = useRef('departures'); // the Timetable's switch starts on it
  const stationId = renfeRawId(station.id);
  // Entering or leaving Timetable builds the tabs again, so a focused tab is lost: it goes to the chosen one.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (refocus.current) cardRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    refocus.current = false;
  }, [view]);
  // Timetable opens the panel; leaving it restores the previous size.
  const changeView = (v) => {
    if (v !== view) {
      refocus.current = document.activeElement?.getAttribute('role') === 'tab' && cardRef.current.contains(document.activeElement);
      if (v === 'timetable') { reportUsage('feature_open', { feature: 'timetable', name: station.name ?? null }); wasExpanded.current = isExpanded; setIsExpanded(true); } else if (view === 'timetable') setIsExpanded(wasExpanded.current);
    }
    if (v !== 'timetable') lastList.current = v;
    setView(v);
  };
  // All-trains Board (#269): the Adif rows replace the Cercanías rows; without a board the Cercanías rows stay (ADR-0024 decision 10),
  // with the bundled long-distance trains beside them (#465, ADR-0032).
  const allTrains = Boolean(station.allTrains) && allTrainsOn();
  const heard = useAdifRows(stationId, allTrains, arrivals);
  // Without a connection an old Adif board gives way to the bundled rows and the note at once (ADR-0039).
  const noNetwork = useDeviceOffline();
  const adif = allTrains && noNetwork ? { ...heard, rows: null, other: () => null, failed: true, waiting: false, stalled: true } : heard;
  const silent = !adif.rows && (adif.stalled || adif.failed);
  const { rows: byNewTime, other: otherRows, nowSec, cancelled, longDistanceEnded, down, offline } = useRenfeBoard(stationId, station.lines, { arrivals, withLongDistance: silent, sayDown: true });
  // The board lists trains by the time on the ticket (ADR-0030); the hook's order is by new time, which the connecting trains and the journey planner need.
  const rows = useMemo(() => byNewTime && [...byNewTime].sort((x, y) => x.scheduledMin - y.scheduledMin), [byNewTime]);
  // What the sheet knows as cancelled today, for the Timetable tab: the feed's numbers, and both numbers of an Adif row that the feed cancels under either.
  const cancelKey = view === 'timetable' && cancelled?.size ? [...new Set([...cancelled, ...adif.both().filter((r) => isCancelledAdifRow(r, cancelled, adif.now)).flatMap((r) => [r.number, r.technicalNumber])])].sort().join() : '';
  const liveNumbers = useMemo(() => new Set(down ? [] : (rows ?? []).filter((r) => r.live).flatMap((r) => r.numbers ?? [])), [rows, down]);
  // The search (#473) filters the list on screen and keeps its text over the tabs. A query of only spaces or punctuation is no search.
  const [query, setQuery] = useState('');
  const search = searchActive(query) ? query : '';
  const found = (list) => list?.filter((r) => trainMatches(r, search));
  const adifFound = adif.rows && found(stillListed(adif.rows, cancelled, adif.now));
  const shownRows = found(rows);
  // The list that is not shown, for the offer of its matches.
  const otherList = () => (adif.rows ? stillListed(adif.other() ?? [], cancelled, adif.now) : otherRows?.());
  const others = search && view !== 'timetable' ? found(otherList())?.length ?? 0 : 0;
  // Service-day minutes past 1440 are the next calendar day, and after midnight so is the clock: the Tomorrow line compares calendar days, as the Adif table does.
  const tomorrowAt = allTrains && shownRows ? shownRows.findIndex((r) => Math.floor(r.scheduledMin / 1440) > Math.floor(nowSec / 86400)) : -1;
  // `block`: the Board Status Button, the live one or the Timetable's for its day (ADR-0037).
  const tabs = (block) => <BoardSearch pill={<ViewPill view={view} onChange={changeView} t={t} tabs={TABS} label="flights.showAria" />} block={block} label={t('renfe.search')} query={query} onQuery={setQuery} />;
  const noMatch = <NoMatch t={t} query={query} />;
  const waiting = (rows === null && !adif.failed) || (adif.waiting && !(adif.stalled && rows?.length));
  // Switching tabs shows a new list: start at the top so the pill stays in view (like StationPanel).
  const bodyRef = useRef(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [view]);
  // A new query shows the soonest matches. Not in Timetable, which places its own scroll.
  useEffect(() => { if (view !== 'timetable' && bodyRef.current) bodyRef.current.scrollTop = 0; }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cercanías lines only: a long-distance train gets no notice.
  const boardLines = withRowLines(station.lines ?? [], (adif.rows || rows || []).filter((r) => r.line));
  const liveNotices = useLiveNotices(undefined, 'renfe', boardLines, Date.now());
  const marks = lineMarks(liveNotices);
  const notices = withStopNotices(useTodayNotices('renfe', boardLines, Date.now(), liveNotices), useStopNotices('renfe', stationId, Date.now()));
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

  // With a journey open the field is not on screen: Escape and Back keep what they do there.
  const searchToClear = Boolean(query) && !journeyIsOpen;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      if (searchToClear) setQuery('');
      else guardRef.current(triggerDismiss);
    };
    // Android Back clears the search before the board closes: a cancelled event means it did.
    // An open dialog answers Back itself: Chrome runs this listener before the day sheet's.
    const onBack = (e) => {
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (searchToClear) { setQuery(''); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(JOURNEY_BACK, onBack);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(JOURNEY_BACK, onBack); };
  }, [triggerDismiss, searchToClear]);
  // The button that calls this is on the list that goes out of sight, so the focus moves to the scroll area.
  const showOther = () => { flushSync(() => changeView(arrivals ? 'departures' : 'arrivals')); bodyRef.current?.focus(); };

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
              ...BOTTOM_SHEET_STYLE,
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
        <SheetHandle isExpanded={isExpanded} onToggle={() => setIsExpanded((v) => !v)} journey={journeySheet} handleProps={handleProps} />
      )}
      <header
        className="station-panel-header"
        onClick={keepTap}
        data-drag-surface="true"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 12px', padding: !landscape ? '0 16px 12px' : '12px 16px 12px', borderBottom: '1px solid var(--border-color)' }}
        {...(!landscape ? handleProps : {})}
      >
        <RenfeMark size={34} data-testid="station-header-icon" style={{ marginRight: -2 }} />{/* 10 px to the name, as in the Metro sheet; the header's gap is 12 */}
        {/* As wide as the longest word of the name, then it grows: when that does not fit, the buttons go to a second line and no word breaks. */}
        <div style={{ minWidth: 0, width: 'min-content', display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 auto', overflow: 'hidden' }}>
          <h2 style={{ fontSize: '1.02rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: 0, margin: 0, overflowWrap: 'break-word' }}>
            {station.name}
          </h2>
          <div className="station-header-meta renfe-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 5, width: 0, minWidth: '100%', overflowX: 'auto', scrollbarWidth: 'none' }}>
            {(station.lines ?? []).map((l) => <RenfeLineBadge key={l} line={l} size={20} style={{ fontSize: '.72rem' }} />)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0, marginLeft: 'auto' }}>
          {journeyDestination && <GetMeHereButton mode={journeySheet.mode} onClick={() => { if (journeySheet.mode === 'navigate') journey.start(); else journeySheet.go(); }} />}
          {landscape && (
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
          )}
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
      <div ref={bodyRef} className="station-panel-body board-box" tabIndex={-1} style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '0 10px calc(8px + var(--sheet-end, 0px))' }}>
        {view === 'timetable' ? (
          <RenfeTimetable key={stationId} stationId={stationId} lines={station.lines ?? []} allTrains={allTrains} cancelKey={cancelKey} startArrivals={lastList.current === 'arrivals'} theme={theme} name={station.name} pill={tabs} query={search} />
        ) : (
          <>
        <div ref={pillRef} style={{ display: 'flow-root', position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)' }}>
          {tabs(<BoardStatusButton key={stationId} name={station.name} network="renfe" boardLines={boardLines} notices={notices} />)}
        </div>
        <FeedDownLine down={down && !adif.rows && !waiting} offline={offline} theme={theme} />
        {others > 0 && <OtherMatches kind={view} n={others} onClick={showOther} />}
        {adif.rows ? (
          <>
            {search && !adifFound.length ? noMatch : <AdifTable rows={adifFound} marks={marks} now={adif.now} seenAt={adif.seenAt} liveNumbers={liveNumbers} cancelled={cancelled} theme={theme} t={t} top={pillHeight} name={station.name} arrivals={arrivals} />}
            <p data-testid="adif-footnote" style={NOTE_STYLE}>{t('renfe.adifFootnote')}</p>
          </>
        ) : (
          <>
        {waiting ? (
          <p data-testid="arrivals-loading" style={MESSAGE_STYLE}><WaveDots size={6} /></p>
        ) : !rows?.length ? (
          adif.failed ? null : <p data-testid="no-live-arrivals" style={MESSAGE_STYLE}>{t(arrivals ? 'renfe.noArrivals' : liveNotices.some((n) => n.kind === 'allNight') ? 'stationPanel.noLiveTrains' : 'stationPanel.serviceEnded')}</p>
        ) : search && !shownRows.length ? noMatch : (
          <BoardTable t={t} top={pillHeight} name={station.name} arrivals={arrivals}>
            {/* A row with no line is a bundled long-distance train: operator badge and number, no live mark. */}
            {shownRows.map((r, i) => (
              <React.Fragment key={r.key}>
              {i === tomorrowAt && <TomorrowRow t={t} />}
              <TrainRow rowKey={r.key} nodeKey={`${r.line}|${r.product}|${theme}|${marks[r.line]}`} node={r.line ? <RenfeLineBadge line={r.line} size={24} style={{ fontSize: '.78rem' }} mark={marks[r.line]} /> : <AdifBadge row={r} theme={theme} />}
                destination={r.destination} shortName={r.shortName} number={r.line ? undefined : r.number} platform={r.platform}
                scheduledMs={serviceMs(r.scheduledMin)} delayMin={r.delayMin} cancelled={r.cancelled} live={r.line ? { isLive: r.live } : undefined} now={serviceMs(nowSec / 60)} arrival={arrivals} down={down} />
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
