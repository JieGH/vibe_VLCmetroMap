// The Flight Board (#303, ADR-0027): Valencia Airport's departures and arrivals, full screen and always dark. Loaded only when opened.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { X, TriangleAlert, Search } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useFlights } from '../services/useFlights';
import { useFlightBoardOff } from '../services/flightBoardOff';
import { clock, flightKey, onBoard, FLIGHT_BACK } from '../utils/flightBoard';
import { flightMatches, searchActive } from '../utils/flightSearch';
import { reducedMotion } from '../utils/reducedMotion';
import Board from './FlightList';
import './FlightBoard.css';

const AIRPORT_CODE = 'VLC';
const TURN_MS = 3000;
// Another modal dialog drawn above the board (the location rationale, z-index 3000) owns the keyboard. The menu and the status panel are drawn under it.
const zOf = (el) => { for (let n = el; n; n = n.parentElement) { const v = parseInt(getComputedStyle(n).zIndex, 10); if (!Number.isNaN(v)) return v; } return 0; };
const covered = (root) => [...document.querySelectorAll('[aria-modal="true"]')].some((d) => d !== root && zOf(d) > zOf(root));

export default function FlightBoard({ onClose }) {
  const { t } = useTranslation();
  const { boards, offline, now } = useFlights();
  const off = useFlightBoardOff();
  const [dir, setDir] = useState('departures');
  const [shown, setShown] = useState(0);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null); // { kind, key }: one flight at a time, over both lists
  const field = useRef(null);
  const toggle = useCallback((kind, key) => setOpen((o) => (o?.kind === kind && o.key === key ? null : { kind, key })), []);
  const root = useRef(null);
  const closeBtn = useRef(null);
  // Codeshare numbers take turns; with reduced motion the operator's number stands still.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const id = setInterval(() => setShown((n) => n + 1), TURN_MS);
    return () => clearInterval(id);
  }, []);

  // A dialog takes the focus in, keeps it in (what is behind stays on the page) and gives it back to what opened it.
  useEffect(() => {
    const opener = document.activeElement;
    const keepIn = (e) => { if (!root.current?.contains(e.target) && !covered(root.current)) closeBtn.current?.focus(); };
    closeBtn.current?.focus();
    document.addEventListener('focusin', keepIn);
    return () => {
      document.removeEventListener('focusin', keepIn);
      opener?.focus?.();
    };
  }, []);

  // On the window, so Escape also works after a tap on the dialog's background took the focus away.
  useEffect(() => {
    // One rule for Escape and Android Back: the open flight, then the search text, then the board. False when nothing is left to peel.
    const peel = () => {
      if (open) { root.current.querySelector('.fb-open[aria-expanded="true"]')?.focus(); setOpen(null); return true; }
      if (query) { setQuery(''); return true; }
      return false;
    };
    const onEsc = (e) => {
      if (e.key !== 'Escape' || covered(root.current)) return;
      if (peel()) e.preventDefault(); // or the search field would also clear itself with the flight
      else onClose();
    };
    // The app asks before it closes the board on Android Back; a press the board used is cancelled, so the app leaves it open.
    const onBack = (e) => { if (peel()) e.preventDefault(); };
    window.addEventListener('keydown', onEsc);
    window.addEventListener(FLIGHT_BACK, onBack);
    return () => { window.removeEventListener('keydown', onEsc); window.removeEventListener(FLIGHT_BACK, onBack); };
  }, [onClose, open, query]);

  // A query of only spaces or punctuation is no search. Both lists are searched, so a narrow screen can say when the match is in the other one.
  const searching = searchActive(query);
  const listOf = (kind) => (boards?.[kind].flights ? onBoard(boards[kind].flights, now).filter((f) => flightMatches(f, query)) : null);
  const lists = { departures: listOf('departures'), arrivals: listOf('arrivals') };
  // A flight that left the board or the search closes, and stays closed if it comes back.
  if (open && !lists[open.kind]?.some((f) => flightKey(f) === open.key)) setOpen(null);
  // Changing the list closes a flight open on the one that goes out of sight, or Escape would act on something nobody sees.
  const showList = (k) => { setOpen((o) => (o?.kind === k ? o : null)); setDir(k); };
  const checked = boards ? [boards.departures.checkedAt, boards.arrivals.checkedAt].filter(Boolean).sort()[0] : null;
  // The button that called this is on the list that goes out of sight, so the focus moves to the scroll area of the list that comes into it.
  const showOther = (k) => { flushSync(() => showList(k)); root.current.querySelector(`.fb-board-${k} .fb-scroll`)?.focus(); };
  let body;
  let switcher = null;
  let finder = null;
  if (off) body = <p className="fb-message" role="status">{t('flights.off')}</p>;
  else if (!boards && !offline) body = <p className="fb-message" role="status">{t('flights.loading')}</p>;
  else if (!boards) body = <p className="fb-message" role="status">{t('flights.noConnectionNone')}</p>;
  else {
    // In the header, so it stays in reach and, on a phone turned sideways, shares the title's line.
    switcher = (
      <div className="fb-switch" role="group" aria-label={t('flights.showAria')}>
        {['departures', 'arrivals'].map((k) => (
          <button key={k} type="button" aria-pressed={dir === k} onClick={() => showList(k)}>{t(`flights.${k}`)}</button>
        ))}
      </div>
    );
    finder = (
      <label className="fb-find" data-has-text={query ? '' : undefined}>
        <Search size={20} aria-hidden="true" />
        <input ref={field} type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('flights.search')} placeholder={t('flights.search')}
          enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {query && <button type="button" className="fb-clear" aria-label={t('flights.searchClear')} onClick={() => { setQuery(''); field.current.focus(); }}><X size={18} aria-hidden="true" /></button>}
      </label>
    );
    body = (
      <>
        {offline && checked && <p role="status" className="fb-note"><TriangleAlert size={18} aria-hidden="true" />{t('flights.noConnection', { time: clock(Date.parse(checked)) })}</p>}
        <div className="fb-boards" data-dir={dir}>
          {['departures', 'arrivals'].map((kind, i) => {
            const otherKind = ['arrivals', 'departures'][i];
            return (
              <Board key={kind} kind={kind} board={boards[kind]} now={now} flights={lists[kind]} query={searching ? query : ''} other={lists[otherKind]?.length ?? 0} onShowOther={() => showOther(otherKind)}
                openKey={open?.kind === kind ? open.key : null} onToggle={toggle} shown={shown} />
            );
          })}
        </div>
      </>
    );
  }
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={t('flights.name')} className="fb">
      <header className="fb-head">
        <h1 className="fb-title">{t('flights.title')} <span>{AIRPORT_CODE}</span></h1>
        <button ref={closeBtn} type="button" className="fb-close" onClick={onClose} aria-label={t('flights.close')}><X size={20} aria-hidden="true" /></button>
        {switcher}
        {finder}
      </header>
      {body}
      <p className="fb-credit">{t('flights.credit')}</p>
    </div>
  );
}
