// The list of the Flight Board (#303, ADR-0027) in the table of the station boards: one row per flight, the facts of the open flight, and the list that keeps its place.
import React, { memo, useEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { airportName } from '../utils/airportNames';
import { checkInOpen, clock, flightKey } from '../utils/flightBoard';
import { delayText, LATE_MIN } from '../utils/delay';
import { madridDay } from '../utils/operatorNotices';
import { useKeepPlace } from '../utils/keepPlace';
import { ArrivalsHead } from './ArrivalsTableParts';
import BoardRow from './BoardRow';

const AENA_PAGE = 'https://www.aena.es/es/infovuelos.html'; // Aena's own flight page (Spanish only; the English and Valencian addresses do not exist)
const NOTE_STYLE = { padding: '10px 16px', textAlign: 'center', fontSize: '.78rem', color: 'var(--text-secondary)', margin: 0 };
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };

// The Status Colour role of each flight status (ADR-0028); the ones left out (scheduled, on time, in the air, approaching) have none and read as normal text.
const ROLE = { boarding: 'go', ready: 'go', landed: 'go', bags: 'go', lastcall: 'hurry', delayed: 'change', newgate: 'change', diverted: 'change', cancelled: 'off', closed: 'past', departed: 'past', finished: 'past' };
const LOGO_STYLE = { display: 'block', boxSizing: 'border-box', objectFit: 'contain', padding: 3, borderRadius: 7, background: '#fff' }; // white, or the dark logos vanish in the dark theme
// memo: the codeshare turn (every 3 s) re-renders only the rows that have codeshares, not the whole list.
const Row = memo(({ f, kind, shown, checkIn, open, onToggle }) => {
  const { t, language } = useTranslation();
  const cancelled = f.status === 'cancelled';
  const expected = !cancelled && f.expected != null && clock(f.expected) !== clock(f.scheduled) ? clock(f.expected) : null;
  const late = !cancelled && f.delay != null && f.delay >= LATE_MIN;
  const place = kind === 'departures' ? f.gate : f.belt;
  const names = [f.no, ...(f.also ?? [])];
  const city = airportName(f.iata, language, f.city);
  const key = flightKey(f);
  const id = `fb-d-${kind}-${key}`;
  const role = ROLE[f.status];
  // Facts we have, in the order of the flight's day; the ones Aena left empty are not listed. The live aircraft (#306) will add its facts here.
  const facts = [
    ['numbers', names.join(', ')], ['airline', f.airline], ['scheduled', clock(f.scheduled)], ['expected', !cancelled && f.expected != null ? clock(f.expected) : null],
    ['statusHead', t(`flights.status.${f.status}`) + (late ? `, ${t('flights.delay', { time: delayText(f.delay) })}` : '')], ['terminal', f.terminal], ['aircraft', f.type],
    ...(kind === 'departures' ? [['desks', f.desks], ['gate', f.gate]] : [['hall', f.hall], ['belt', f.belt]]),
  ].filter(([, v]) => v);
  // The codeshares take turns in the second line; the operator's own number is the badge after the city.
  const others = f.also ?? [];
  const turn = others.length > 0 && (
    <span style={{ fontWeight: 400 }}>
      <span aria-hidden="true">{others[shown % others.length]}{others.length > 1 && ` +${others.length - 1}`}</span>
      <span className="visually-hidden">{f.no}. {t('flights.alsoAs', { numbers: others.join(', ') })}</span>
    </span>
  );
  const labels = [
    checkIn && { role: 'place', text: `${t('flights.checkIn')} ${f.desks}` },
    !cancelled && place && { role: 'place', text: `${t(kind === 'departures' ? 'flights.gate' : 'flights.belt')} ${place}` },
    { role, text: t(`flights.status.${f.status}`) },
  ].filter(Boolean);
  const time = !expected ? { big: clock(f.scheduled) }
    : { big: expected, bigRole: late ? 'change' : undefined, flag: late ? t('flights.newTime') : undefined, first: clock(f.scheduled), firstWord: t('flights.scheduled'), delay: late ? `+${delayText(f.delay)}` : undefined, delayRole: 'change' };
  return (
    <>
    <BoardRow rowKey={key} open={open} onToggle={() => onToggle(key)} past={role === 'past'} cancelled={cancelled}
      node={<><span className="visually-hidden">{t('flights.airline')}</span><img src={`/airlines/${f.no.slice(0, 2)}.png`} alt="" width={32} height={32} loading="lazy" decoding="async" style={LOGO_STYLE} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /></>}
      name={city} number={f.no} labels={labels} aside={turn} time={time}
      nameProps={{ 'aria-expanded': open, 'aria-controls': open ? id : undefined, 'aria-label': t(kind === 'departures' ? 'flights.detailsTo' : 'flights.detailsFrom', { no: f.no, city, time: clock(f.scheduled) }) }} />
    {open && (
      <tr className="fb-detail" id={id} style={{ background: 'var(--bg-hover)' }}>
        <td colSpan={3} style={{ padding: '2px 10px 10px', fontSize: '.85rem' }}>
          <dl>{facts.map(([k, v]) => <React.Fragment key={k}><dt>{t(`flights.${k}`)}</dt><dd>{v}</dd></React.Fragment>)}</dl>
        </td>
      </tr>
    )}
    </>
  );
});

export default function Board({ kind, board, now, flights, query, other, openKey, onToggle, onShowOther, shown, warn }) {
  const { t, language } = useTranslation();
  const title = t(`flights.${kind}`);
  const today = madridDay(now);
  // A flight just past midnight but still on today's board belongs to today; only a later day gets the line.
  const tomorrowAt = flights?.findIndex((f) => madridDay(f.scheduled) > today) ?? -1;
  const date = tomorrowAt >= 0 ? new Intl.DateTimeFormat(LOCALE[language] ?? LOCALE.en, { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }).format(flights[tomorrowAt].scheduled) : '';
  const list = useRef(null);
  useKeepPlace(list, `${flights?.map(flightKey).join()}|${openKey}`, query);
  // Opening at the foot of the list must not hide the facts below the fold.
  useEffect(() => { if (openKey) list.current.querySelector('.fb-detail')?.scrollIntoView?.({ block: 'nearest' }); }, [openKey]);
  return (
    <>
      {board.stale && (
        <p role="status" className="fb-note" style={{ color: warn }}><TriangleAlert size={18} aria-hidden="true" />{t('flights.stale', { time: clock(Date.parse(board.checkedAt)) })}</p>
      )}
      {query && other > 0 && (
        <button type="button" className="fb-other" onClick={onShowOther}>{t('flights.matchesIn', { board: t(`flights.${kind === 'departures' ? 'arrivals' : 'departures'}`), n: other })}</button>
      )}
      <div ref={list} className="station-panel-body fb-scroll" role="group" aria-label={title} tabIndex={0} style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '0 10px 8px' }}>
        {flights === null && (
          <>
            <p className="fb-message">{t(kind === 'departures' ? 'flights.noDataDepartures' : 'flights.noDataArrivals')}</p>
            <a className="fb-link" href={AENA_PAGE} target="_blank" rel="noreferrer">{t('flights.aenaPage')}</a>
          </>
        )}
        {flights?.length === 0 && <p className="fb-message" role={query ? 'status' : undefined}>{query ? t('flights.noMatch', { q: query.trim() }) : t('flights.empty')}</p>}
        {flights?.length > 0 && (
          <table className="station-arrivals-table board-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{title}</caption>
            <ArrivalsHead t={t} labels={[<span key="airline" className="visually-hidden">{t('flights.airline')}</span>, t(kind === 'departures' ? 'flights.to' : 'flights.from'), t('flights.time')]} />
            <tbody>
              {flights.map((f, i) => (
                <React.Fragment key={flightKey(f)}>
                  {i === tomorrowAt && <tr><th colSpan={3} scope="colgroup" style={{ padding: '6px 6px 2px', textAlign: 'left', fontSize: '.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{t('flights.tomorrow', { date })}</th></tr>}
                  <Row f={f} kind={kind} shown={f.also?.length ? shown : 0} checkIn={kind === 'departures' && checkInOpen(f, now)} open={flightKey(f) === openKey} onToggle={onToggle} />
                </React.Fragment>
              ))}
            </tbody>
          </table>
        )}
        <p style={NOTE_STYLE}>{t('flights.credit')}</p>
      </div>
    </>
  );
}
