// The list of the Flight Board (#303, ADR-0027) in the table of the station boards: one row per flight, the facts of the open flight, and the list that keeps its place.
import React, { memo, useEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { airportName } from '../utils/airportNames';
import { checkInOpen, clock, flightKey } from '../utils/flightBoard';
import { delayText, LATE_MIN } from '../utils/delay';
import { madridDay } from '../utils/operatorNotices';
import { useKeepPlace } from '../utils/keepPlace';
import { BoardHead } from './ArrivalsTableParts';
import BoardRow from './BoardRow';

const AENA_PAGE = 'https://www.aena.es/es/infovuelos.html'; // Aena's own flight page (Spanish only; the English and Valencian addresses do not exist)
const NOTE_STYLE = { padding: '10px 16px', textAlign: 'center', fontSize: '.78rem', color: 'var(--text-secondary)', margin: 0 };
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };

// The Status Colour role of each flight status (ADR-0028); the ones left out (scheduled, on time, in the air, approaching) have none and read as normal text.
const ROLE = { boarding: 'go', ready: 'go', landed: 'go', bags: 'go', lastcall: 'hurry', delayed: 'change', newgate: 'change', diverted: 'change', cancelled: 'off', closed: 'past', departed: 'past', finished: 'past' };
const LOGO_STYLE = { display: 'block', boxSizing: 'border-box', objectFit: 'contain', padding: 2, borderRadius: 6, background: '#fff' }; // white, or the dark logos vanish in the dark theme
export const FlightLogo = ({ no }) => {
  const { t } = useTranslation();
  return <><span className="visually-hidden">{t('flights.airline')}</span><img src={`/airlines/${no.slice(0, 2)}.png`} alt="" width={24} height={24} loading="lazy" decoding="async" style={LOGO_STYLE} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /></>;
};
const Row = memo(({ f, kind, checkIn, open, onToggle }) => {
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
  // Only the status Delayed says how late on line 2; the new time stands under the clock for every status (#374). The time says "Scheduled" for a screen reader when a new time stands below it, so the status word does not.
  const labels = [
    checkIn && { role: 'go', text: `${t('flights.checkIn')} ${f.desks}` },
    { role, text: t(`flights.status.${f.status}`) + (late && f.status === 'delayed' ? ` +${delayText(f.delay)}` : ''), hidden: f.status === 'scheduled' || f.status === 'ontime' },
  ].filter((l) => l && !(expected && f.status === 'scheduled'));
  const time = { big: clock(f.scheduled), bigWord: expected ? t('flights.scheduled') : undefined, below: expected, belowRole: late ? 'change' : undefined, belowWord: expected ? t('flights.expected') : undefined };
  return (
    <>
    <BoardRow rowKey={key} open={open} onToggle={() => onToggle(key)} past={role === 'past'} cancelled={cancelled}
      node={<FlightLogo no={f.no} />}
      name={city} number={names.join(' / ')} place={!cancelled && place ? { text: place, word: t(kind === 'departures' ? 'flights.gate' : 'flights.belt') } : undefined} labels={labels} time={time}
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

export default function Board({ kind, board, now, flights, query, other, openKey, onToggle, onShowOther, warn }) {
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
      <div ref={list} className="station-panel-body fb-scroll" role="group" aria-label={title} tabIndex={0} style={{ flex: '1 1 auto', overflowY: 'auto', padding: '0 10px 8px' }}>
        {flights === null && (
          <>
            <p className="fb-message">{t(kind === 'departures' ? 'flights.noDataDepartures' : 'flights.noDataArrivals')}</p>
            <a className="fb-link" href={AENA_PAGE} target="_blank" rel="noreferrer">{t('flights.aenaPage')}</a>
          </>
        )}
        {flights?.length === 0 && <p className="fb-message" role={query ? 'status' : undefined}>{query ? t('flights.noMatch', { q: query.trim() }) : t('flights.empty')}</p>}
        {flights?.length > 0 && (
          <table className="station-arrivals-table board-table" style={{ borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{title}</caption>
            <BoardHead labels={[t(kind === 'departures' ? 'flights.to' : 'flights.from'), t(kind === 'departures' ? 'flights.gate' : 'flights.belt'), t('flights.time')]} />
            {/* One tbody per flight: the tint of every second row (BoardRow.css) then ignores the Tomorrow line and the open facts. */}
            {flights.map((f, i) => (
                <tbody key={flightKey(f)}>
                  {i === tomorrowAt && <tr><th colSpan={3} scope="colgroup" style={{ padding: '6px 10px 2px', textAlign: 'left', fontSize: '.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{t('flights.tomorrow', { date })}</th></tr>}
                  <Row f={f} kind={kind} checkIn={kind === 'departures' && checkInOpen(f, now)} open={flightKey(f) === openKey} onToggle={onToggle} />
                </tbody>
            ))}
          </table>
        )}
        <p style={NOTE_STYLE}>{t('flights.credit')}</p>
      </div>
    </>
  );
}
