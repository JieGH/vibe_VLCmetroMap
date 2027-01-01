// The contents of the Flight Board sheet (#303, ADR-0027): Valencia Airport's departures and arrivals, one list at a time, and the Timetable (#468, ADR-0032). Loaded only when opened.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useFlightTimetable, useFlights } from '../services/useFlights';
import { useFlightBoardOff } from '../services/flightBoardOff';
import { useNotices, useServiceStatus } from '../services/useServiceStatus';
import { madridDay, networkStatus, noticesBySeriousness } from '../utils/operatorNotices';
import BoardStatusButton from './BoardStatusButton';
import { clock, flightKey, onBoard, FLIGHT_BACK } from '../utils/flightBoard';
import { flightMatches, searchActive } from '../utils/flightSearch';
import { countdownHeat } from '../utils/countdownHeat';
import { ViewPill } from './StationPanel';
import Board from './FlightList';
import BoardSearch from './BoardSearch';
import FlightTimetable from './FlightTimetable';
import { reportUsage } from '../utils/telemetry';
import { MESSAGE_STYLE } from '../utils/layout';
import './FlightBoard.css';

const TABS = [['departures', 'flights.departures'], ['arrivals', 'flights.arrivals'], ['timetable', 'stationPanel.tabTimetable']];

export default function FlightBoard({ theme }) {
  const { t } = useTranslation();
  const { boards, offline, now } = useFlights();
  const off = useFlightBoardOff();
  const [view, setView] = useState('departures');
  const lastList = useRef('departures'); // the Timetable's switch starts on it
  const [ttArrivals, setTtArrivals] = useState(false);
  const ttDirection = ttArrivals ? 'arrivals' : 'departures';
  const timetable = useFlightTimetable(view === 'timetable' && !off ? ttDirection : null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null); // the key of the one flight that is open
  const root = useRef(null);
  const toggle = useCallback((key) => setOpen((o) => (o === key ? null : key)), []);
  // The Board Status Button (ADR-0037): what the Status sheet lists for the airport, without the folded information and what starts on a later day. The same in all three tabs.
  const listed = useNotices('airport', [], now, !off);
  const { networks } = useServiceStatus();
  const minute = Math.floor(now / 60_000);
  const notices = useMemo(() => noticesBySeriousness(networkStatus(listed, now).notices
    .filter((n) => !n.start || madridDay(Date.parse(n.start)) <= madridDay(now))), [listed, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  // A server that leaves the airport out hides its tab of the sheet too: no button, or it would open another network.
  const statusButton = !(networks && !networks.airport) && <BoardStatusButton name={t('flights.title')} network="airport" boardLines={[]} notices={notices} />;
  // Escape and Android Back come here from the sheet: the open flight, then the search text, then the board. A press used here is cancelled.
  useEffect(() => {
    const onBack = (e) => {
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return; // the day sheet answers: Chrome runs this listener first
      if (open) { root.current.querySelector('.fb-open[aria-expanded="true"]')?.focus(); setOpen(null); e.preventDefault(); } else if (query) { setQuery(''); e.preventDefault(); }
    };
    window.addEventListener(FLIGHT_BACK, onBack);
    return () => window.removeEventListener(FLIGHT_BACK, onBack);
  }, [open, query]);

  // A query of only spaces or punctuation is no search. Both lists are searched, so the board can say when the match is in the other one.
  const searching = searchActive(query);
  const listOf = (kind) => (boards?.[kind].flights ? onBoard(boards[kind].flights, now).filter((f) => flightMatches(f, query)) : null);
  const lists = { departures: listOf('departures'), arrivals: listOf('arrivals') };
  // A flight that left the board or the search closes, and stays closed if it comes back.
  if (open && !lists[view]?.some((f) => flightKey(f) === open)) setOpen(null);
  // Changing the list closes the open flight, or Escape would act on something nobody sees.
  const showList = (k) => {
    setOpen(null);
    if (k !== 'timetable') lastList.current = k;
    else if (view !== 'timetable') { setTtArrivals(lastList.current === 'arrivals'); reportUsage('feature_open', { feature: 'timetable', name: 'VLC' }); }
    setView(k);
  };
  const checked = boards ? [boards.departures.checkedAt, boards.arrivals.checkedAt].filter(Boolean).sort()[0] : null;
  // The button that called this is on the list that goes out of sight, so the focus moves to the scroll area of the list that comes into it.
  const showOther = (k) => { flushSync(() => showList(k)); root.current.querySelector('.fb-scroll')?.focus(); };
  const warn = countdownHeat(300, theme);
  const otherKind = view === 'departures' ? 'arrivals' : 'departures';
  let body;
  if (off) body = <p role="status" style={MESSAGE_STYLE}>{t('flights.off')}</p>;
  else {
    let content;
    if (view === 'timetable') {
      content = (
        <div className="station-panel-body fb-scroll board-box" role="group" aria-label={t('stationPanel.tabTimetable')} tabIndex={0} style={{ flex: '1 1 auto', overflowY: 'auto', padding: '0 10px calc(8px + var(--sheet-end, 0px))' }}>
          <FlightTimetable timetable={timetable} arrivals={ttArrivals} onArrivals={setTtArrivals} live={boards?.[ttDirection].flights} query={searching ? query : ''} now={now} />
        </div>
      );
    } else if (!boards) content = <p role="status" style={MESSAGE_STYLE}>{t(offline ? 'flights.noConnectionNone' : 'flights.loading')}</p>;
    else {
      content = (
        <>
          {offline && checked && <p role="status" className="fb-note" style={{ color: warn }}><TriangleAlert size={18} aria-hidden="true" />{t('flights.noConnection', { time: clock(Date.parse(checked)) })}</p>}
          <Board key={view} kind={view} board={boards[view]} now={now} flights={lists[view]} query={searching ? query : ''} other={lists[otherKind]?.length ?? 0} onShowOther={() => showOther(otherKind)}
            openKey={open} onToggle={toggle} warn={warn} />
        </>
      );
    }
    body = (
      <>
        <BoardSearch pill={<ViewPill view={view} onChange={showList} t={t} tabs={TABS} label="flights.showAria" />} block={statusButton} label={t('flights.search')} query={query} onQuery={setQuery}
          style={{ padding: '0 10px', background: 'var(--bg-panel-solid)' }} />
        {content}
      </>
    );
  }
  return <div ref={root} className="fb-root" style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>{body}</div>;
}
