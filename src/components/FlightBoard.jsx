// The contents of the Flight Board sheet (#303, ADR-0027): Valencia Airport's departures and arrivals, one list at a time. Loaded only when opened.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { X, TriangleAlert, Search } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useFlights } from '../services/useFlights';
import { useFlightBoardOff } from '../services/flightBoardOff';
import { clock, flightKey, onBoard, FLIGHT_BACK } from '../utils/flightBoard';
import { flightMatches, searchActive } from '../utils/flightSearch';
import { reducedMotion } from '../utils/reducedMotion';
import { countdownHeat } from '../utils/countdownHeat';
import { ViewPill } from './StationPanel';
import Board from './FlightList';
import './FlightBoard.css';

const TURN_MS = 3000;
const MESSAGE_STYLE = { padding: '24px 16px', textAlign: 'center', fontSize: '.88rem', color: 'var(--text-secondary)', margin: 0 };
const TABS = [['departures', 'flights.departures'], ['arrivals', 'flights.arrivals']];

export default function FlightBoard({ theme }) {
  const { t } = useTranslation();
  const { boards, offline, now } = useFlights();
  const off = useFlightBoardOff();
  const [dir, setDir] = useState('departures');
  const [shown, setShown] = useState(0);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null); // the key of the one flight that is open
  const field = useRef(null);
  const root = useRef(null);
  const toggle = useCallback((key) => setOpen((o) => (o === key ? null : key)), []);
  // Codeshare numbers take turns; with reduced motion the operator's number stands still.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const id = setInterval(() => setShown((n) => n + 1), TURN_MS);
    return () => clearInterval(id);
  }, []);

  // Escape and Android Back come here from the sheet: the open flight, then the search text, then the board. A press used here is cancelled.
  useEffect(() => {
    const onBack = (e) => {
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
  if (open && !lists[dir]?.some((f) => flightKey(f) === open)) setOpen(null);
  // Changing the list closes the open flight, or Escape would act on something nobody sees.
  const showList = (k) => { setOpen(null); setDir(k); };
  const checked = boards ? [boards.departures.checkedAt, boards.arrivals.checkedAt].filter(Boolean).sort()[0] : null;
  // The button that called this is on the list that goes out of sight, so the focus moves to the scroll area of the list that comes into it.
  const showOther = (k) => { flushSync(() => showList(k)); root.current.querySelector('.fb-scroll')?.focus(); };
  const warn = countdownHeat(300, theme);
  const kind = dir;
  const otherKind = kind === 'departures' ? 'arrivals' : 'departures';
  let body;
  if (off) body = <p role="status" style={MESSAGE_STYLE}>{t('flights.off')}</p>;
  else if (!boards && !offline) body = <p role="status" style={MESSAGE_STYLE}>{t('flights.loading')}</p>;
  else if (!boards) body = <p role="status" style={MESSAGE_STYLE}>{t('flights.noConnectionNone')}</p>;
  else {
    body = (
      <>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 8px', padding: '0 10px', background: 'var(--bg-panel-solid)' }}>
          <div className="fb-pill"><ViewPill view={dir} onChange={showList} t={t} tabs={TABS} label="flights.showAria" /></div>
          <label className="fb-find" data-has-text={query ? '' : undefined}>
            <Search size={20} aria-hidden="true" />
            <input ref={field} type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('flights.search')} placeholder={t('flights.search')}
              enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            {query && <button type="button" className="fb-clear" aria-label={t('flights.searchClear')} onClick={() => { setQuery(''); field.current.focus(); }}><X size={18} aria-hidden="true" /></button>}
          </label>
        </div>
        {offline && checked && <p role="status" className="fb-note" style={{ color: warn }}><TriangleAlert size={18} aria-hidden="true" />{t('flights.noConnection', { time: clock(Date.parse(checked)) })}</p>}
        <Board key={kind} kind={kind} board={boards[kind]} now={now} flights={lists[kind]} query={searching ? query : ''} other={lists[otherKind]?.length ?? 0} onShowOther={() => showOther(otherKind)}
          openKey={open} onToggle={toggle} shown={shown} theme={theme} warn={warn} />
      </>
    );
  }
  return <div ref={root} style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>{body}</div>;
}
