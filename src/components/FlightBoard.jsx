// The Flight Board (#303, ADR-0027): Valencia Airport's departures and arrivals, full screen and always dark. Loaded only when opened.
import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useFlights } from '../services/useFlights';
import { useFlightBoardOff } from '../services/flightBoardOff';
import { airportName } from '../utils/airportNames';
import { onBoard } from '../utils/flightBoard';
import { madridDay } from '../utils/operatorNotices';
import { reducedMotion } from '../utils/reducedMotion';
import { capture, restore } from '../utils/keepPlace';
import { CANCELLED_NAME_STYLE, cancelledWordStyle } from '../utils/countdownHeat';
import './FlightBoard.css';

const AENA_PAGE = 'https://www.aena.es/es/infovuelos.html'; // Aena's own flight page (Spanish only; the English and Valencian addresses do not exist)
const AIRPORT_CODE = 'VLC';
const LATE_MIN = 5; // under this a delay is noise
const TURN_MS = 3000;
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };
// Madrid time on any device, in 24 hours, as the airport shows it.
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clock = (ms) => clockFormat.format(ms);

// Another modal dialog drawn above the board (the location rationale, z-index 3000) owns the keyboard. The menu and the status panel are drawn under it.
const zOf = (el) => { for (let n = el; n; n = n.parentElement) { const v = parseInt(getComputedStyle(n).zIndex, 10); if (!Number.isNaN(v)) return v; } return 0; };
const covered = (root) => [...document.querySelectorAll('[aria-modal="true"]')].some((d) => d !== root && zOf(d) > zOf(root));

const TONE = { boarding: 'good', lastcall: 'good', ready: 'good', approaching: 'good', air: 'good', landed: 'good', bags: 'good', delayed: 'warn', newgate: 'warn', diverted: 'warn' };

// memo: the codeshare turn (every 3 s) re-renders only the rows that have codeshares, not the whole list.
const Row = memo(({ f, kind, shown, t, language }) => {
  const cancelled = f.status === 'cancelled';
  const expected = !cancelled && f.expected != null && clock(f.expected) !== clock(f.scheduled) ? clock(f.expected) : null;
  const late = !cancelled && f.delay != null && f.delay >= LATE_MIN;
  const place = kind === 'departures' ? f.gate : f.belt;
  const names = [f.no, ...(f.also ?? [])];
  return (
    <div role="row" className="fb-row" data-key={`${f.no}-${f.scheduled}`}>
      <span role="cell" className="fb-time">{clock(f.scheduled)}</span>
      <span role="cell" className="fb-exp">{expected && <><span className="fb-sr">{t('flights.expected')} </span>{expected}</>}</span>
      <span role="cell" className="fb-no">
        {names.length === 1 ? f.no : (
          <>
            <span aria-hidden="true">{names[shown % names.length]} +{names.length - 1}</span>
            <span className="fb-sr">{f.no}. {t('flights.alsoAs', { numbers: f.also.join(', ') })}</span>
          </>
        )}
      </span>
      <span role="cell" className="fb-city" style={cancelled ? CANCELLED_NAME_STYLE : undefined}>{airportName(f.iata, language, f.city)}</span>
      <span role="cell" className="fb-place">{place && <><span className="fb-sr">{t(kind === 'departures' ? 'flights.gate' : 'flights.belt')} </span>{place}</>}</span>
      <span role="cell" className={`fb-status fb-status-${TONE[f.status] ?? 'dim'}`} style={cancelled ? cancelledWordStyle('dark') : undefined}>
        {t(`flights.status.${f.status}`)}
        {late && <small>{t('flights.delay', { n: f.delay })}</small>}
      </span>
    </div>
  );
});

const Table = ({ label, kind, flights, shown, t, language }) => (
  <div role="table" aria-label={label} className="fb-table">
    <div role="row" className="fb-head-row">
      {[['time', 'time'], ['expected', 'expected'], ['flight', 'flight'], ['city', kind === 'departures' ? 'to' : 'from'], ['place', kind === 'departures' ? 'gate' : 'belt'], ['status', 'statusHead']].map(([cls, k]) => (
        <span key={cls} role="columnheader" className={`fb-h-${cls}`}>{t(`flights.${k}`)}</span>
      ))}
    </div>
    {flights.map((f) => <Row key={`${f.no}-${f.scheduled}`} f={f} kind={kind} shown={f.also?.length ? shown : 0} t={t} language={language} />)}
  </div>
);

const Board = ({ kind, board, now, shown, t, language }) => {
  const title = t(`flights.${kind}`);
  const flights = board.flights ? onBoard(board.flights, now) : null;
  const today = madridDay(now);
  // A flight just past midnight but still on today's board belongs to today; only a later day gets the heading.
  const later = flights?.filter((f) => madridDay(f.scheduled) > today) ?? [];
  const current = flights?.filter((f) => madridDay(f.scheduled) <= today) ?? [];
  const date = later.length ? new Intl.DateTimeFormat(LOCALE[language] ?? LOCALE.en, { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }).format(later[0].scheduled) : '';
  const heading = t('flights.tomorrow', { date });
  const list = useRef(null);
  const snap = useRef([]);
  // Render runs before the DOM changes, so this still sees the list as the finger left it; the layout effect then puts that flight back.
  if (list.current) snap.current = capture(list.current) ?? snap.current;
  useLayoutEffect(() => { restore(list.current, snap.current); });
  useEffect(() => {
    const el = list.current;
    const save = () => { snap.current = capture(el) ?? snap.current; };
    // A turned phone or a switch back to this list lays the rows out again; the width is what moves the rows.
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      restore(el, snap.current);
    });
    el.addEventListener('scroll', save, { passive: true });
    ro.observe(el);
    return () => { el.removeEventListener('scroll', save); ro.disconnect(); };
  }, []);
  return (
    <section className={`fb-board fb-board-${kind}`} aria-labelledby={`fb-${kind}`}>
      <h2 id={`fb-${kind}`}>{title}</h2>
      {board.stale && (
        <p role="status" className="fb-note"><TriangleAlert size={18} aria-hidden="true" />{t('flights.stale', { time: clock(Date.parse(board.checkedAt)) })}</p>
      )}
      <div ref={list} className="fb-scroll" role="group" aria-labelledby={`fb-${kind}`} tabIndex={0}>
        {flights === null && (
          <>
            <p className="fb-message">{t(kind === 'departures' ? 'flights.noDataDepartures' : 'flights.noDataArrivals')}</p>
            <a className="fb-link" href={AENA_PAGE} target="_blank" rel="noreferrer">{t('flights.aenaPage')}</a>
          </>
        )}
        {flights?.length === 0 && <p className="fb-message">{t('flights.empty')}</p>}
        {current.length > 0 && <Table label={title} kind={kind} flights={current} shown={shown} t={t} language={language} />}
        {later.length > 0 && (
          <>
            <h3>{heading}</h3>
            <Table label={`${title}, ${heading}`} kind={kind} flights={later} shown={shown} t={t} language={language} />
          </>
        )}
      </div>
    </section>
  );
};

export default function FlightBoard({ onClose }) {
  const { t, language } = useTranslation();
  const { boards, offline, now } = useFlights();
  const off = useFlightBoardOff();
  const [dir, setDir] = useState('departures');
  const [shown, setShown] = useState(0);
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
    const onEsc = (e) => { if (e.key === 'Escape' && !covered(root.current)) onClose(); };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const checked = boards ? [boards.departures.checkedAt, boards.arrivals.checkedAt].filter(Boolean).sort()[0] : null;
  let body;
  let switcher = null;
  if (off) body = <p className="fb-message" role="status">{t('flights.off')}</p>;
  else if (!boards && !offline) body = <p className="fb-message" role="status">{t('flights.loading')}</p>;
  else if (!boards) body = <p className="fb-message" role="status">{t('flights.noConnectionNone')}</p>;
  else {
    // In the header, so it stays in reach and, on a phone turned sideways, shares the title's line.
    switcher = (
      <div className="fb-switch" role="group" aria-label={t('flights.showAria')}>
        {['departures', 'arrivals'].map((k) => (
          <button key={k} type="button" aria-pressed={dir === k} onClick={() => setDir(k)}>{t(`flights.${k}`)}</button>
        ))}
      </div>
    );
    body = (
      <>
        {offline && checked && <p role="status" className="fb-note"><TriangleAlert size={18} aria-hidden="true" />{t('flights.noConnection', { time: clock(Date.parse(checked)) })}</p>}
        <div className="fb-boards" data-dir={dir}>
          <Board kind="departures" board={boards.departures} now={now} shown={shown} t={t} language={language} />
          <Board kind="arrivals" board={boards.arrivals} now={now} shown={shown} t={t} language={language} />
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
      </header>
      {body}
      <p className="fb-credit">{t('flights.credit')}</p>
    </div>
  );
}
