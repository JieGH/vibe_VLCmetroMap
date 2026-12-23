// The two lists of the Flight Board (#303, ADR-0027): one row per flight, the facts of the open flight, and the list that keeps its place.
import React, { memo, useEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { airportName } from '../utils/airportNames';
import { clock, flightKey } from '../utils/flightBoard';
import { madridDay } from '../utils/operatorNotices';
import { useKeepPlace } from '../utils/keepPlace';
import { CANCELLED_NAME_STYLE, cancelledWordStyle } from '../utils/countdownHeat';

const AENA_PAGE = 'https://www.aena.es/es/infovuelos.html'; // Aena's own flight page (Spanish only; the English and Valencian addresses do not exist)
const LATE_MIN = 5; // under this a delay is noise
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };

const TONE = { boarding: 'good', lastcall: 'good', ready: 'good', approaching: 'good', air: 'good', landed: 'good', bags: 'good', delayed: 'warn', newgate: 'warn', diverted: 'warn' };
// memo: the codeshare turn (every 3 s) re-renders only the rows that have codeshares, not the whole list.
const Row = memo(({ f, kind, shown, open, onToggle }) => {
  const { t, language } = useTranslation();
  const cancelled = f.status === 'cancelled';
  const expected = !cancelled && f.expected != null && clock(f.expected) !== clock(f.scheduled) ? clock(f.expected) : null;
  const late = !cancelled && f.delay != null && f.delay >= LATE_MIN;
  const place = kind === 'departures' ? f.gate : f.belt;
  const names = [f.no, ...(f.also ?? [])];
  const city = airportName(f.iata, language, f.city);
  const id = `fb-d-${kind}-${flightKey(f)}`;
  // Facts we have, in the order of the flight's day; the ones Aena left empty are not listed. The live aircraft (#306) will add its facts here.
  const facts = [
    ['numbers', names.join(', ')], ['airline', f.airline], ['scheduled', clock(f.scheduled)], ['expected', !cancelled && f.expected != null ? clock(f.expected) : null],
    ['statusHead', t(`flights.status.${f.status}`) + (late ? `, ${t('flights.delay', { n: f.delay })}` : '')], ['terminal', f.terminal], ['aircraft', f.type],
    ...(kind === 'departures' ? [['desks', f.desks], ['gate', f.gate]] : [['hall', f.hall], ['belt', f.belt]]),
  ].filter(([, v]) => v);
  return (
    <>
    <div role="row" className="fb-row" data-key={flightKey(f)} data-open={open || undefined}>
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
      <span role="cell" className="fb-city">
        {/* The button's own box is only the city; its ::after covers the whole row, so a tap anywhere on the row opens the flight. */}
        <button type="button" className="fb-open" style={cancelled ? CANCELLED_NAME_STYLE : undefined} aria-expanded={open} aria-controls={open ? id : undefined}
          aria-label={t(kind === 'departures' ? 'flights.detailsTo' : 'flights.detailsFrom', { no: f.no, city, time: clock(f.scheduled) })} onClick={() => onToggle(kind, flightKey(f))}>{city}</button>
      </span>
      <span role="cell" className="fb-place">{place && <><span className="fb-sr">{t(kind === 'departures' ? 'flights.gate' : 'flights.belt')} </span>{place}</>}</span>
      <span role="cell" className={`fb-status fb-status-${TONE[f.status] ?? 'dim'}`} style={cancelled ? cancelledWordStyle('dark') : undefined}>
        {t(`flights.status.${f.status}`)}
        {late && <small>{t('flights.delay', { n: f.delay })}</small>}
      </span>
    </div>
    {open && (
      <div role="row" className="fb-detail" id={id}>
        <div role="cell" aria-colspan={6}>
          <dl>{facts.map(([k, v]) => <React.Fragment key={k}><dt>{t(`flights.${k}`)}</dt><dd>{v}</dd></React.Fragment>)}</dl>
        </div>
      </div>
    )}
    </>
  );
});

const Table = ({ label, kind, flights, shown, openKey, onToggle }) => {
  const { t } = useTranslation();
  return (
    <div role="table" aria-label={label} className="fb-table">
      <div role="row" className="fb-head-row">
        {[['time', 'time'], ['expected', 'expected'], ['flight', 'flight'], ['city', kind === 'departures' ? 'to' : 'from'], ['place', kind === 'departures' ? 'gate' : 'belt'], ['status', 'statusHead']].map(([cls, k]) => (
          <span key={cls} role="columnheader" className={`fb-h-${cls}`}>{t(`flights.${k}`)}</span>
        ))}
      </div>
      {flights.map((f) => <Row key={flightKey(f)} f={f} kind={kind} shown={f.also?.length ? shown : 0} open={flightKey(f) === openKey} onToggle={onToggle} />)}
    </div>
  );
};

export default function Board({ kind, board, now, flights, query, other, openKey, onToggle, onShowOther, shown }) {
  const { t, language } = useTranslation();
  const title = t(`flights.${kind}`);
  const today = madridDay(now);
  // A flight just past midnight but still on today's board belongs to today; only a later day gets the heading.
  const later = flights?.filter((f) => madridDay(f.scheduled) > today) ?? [];
  const current = flights?.filter((f) => madridDay(f.scheduled) <= today) ?? [];
  const date = later.length ? new Intl.DateTimeFormat(LOCALE[language] ?? LOCALE.en, { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }).format(later[0].scheduled) : '';
  const heading = t('flights.tomorrow', { date });
  const list = useRef(null);
  useKeepPlace(list, `${flights?.map(flightKey).join()}|${openKey}`, query);
  // Opening at the foot of the list must not hide the facts below the fold.
  useEffect(() => { if (openKey) list.current.querySelector('.fb-detail')?.scrollIntoView?.({ block: 'nearest' }); }, [openKey]);
  return (
    <section className={`fb-board fb-board-${kind}`} aria-labelledby={`fb-${kind}`}>
      <h2 id={`fb-${kind}`}>{title}</h2>
      {board.stale && (
        <p role="status" className="fb-note"><TriangleAlert size={18} aria-hidden="true" />{t('flights.stale', { time: clock(Date.parse(board.checkedAt)) })}</p>
      )}
      {query && other > 0 && (
        <button type="button" className="fb-other" onClick={onShowOther}>{t('flights.matchesIn', { board: t(`flights.${kind === 'departures' ? 'arrivals' : 'departures'}`), n: other })}</button>
      )}
      <div ref={list} className="fb-scroll" role="group" aria-labelledby={`fb-${kind}`} tabIndex={0}>
        {flights === null && (
          <>
            <p className="fb-message">{t(kind === 'departures' ? 'flights.noDataDepartures' : 'flights.noDataArrivals')}</p>
            <a className="fb-link" href={AENA_PAGE} target="_blank" rel="noreferrer">{t('flights.aenaPage')}</a>
          </>
        )}
        {flights?.length === 0 && <p className="fb-message" role={query ? 'status' : undefined}>{query ? t('flights.noMatch', { q: query.trim() }) : t('flights.empty')}</p>}
        {current.length > 0 && <Table label={title} kind={kind} flights={current} shown={shown} openKey={openKey} onToggle={onToggle} />}
        {later.length > 0 && (
          <>
            <h3>{heading}</h3>
            <Table label={`${title}, ${heading}`} kind={kind} flights={later} shown={shown} openKey={openKey} onToggle={onToggle} />
          </>
        )}
      </div>
    </section>
  );
}
