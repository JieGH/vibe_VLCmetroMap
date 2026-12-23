// The list of the Flight Board (#303, ADR-0027) in the table of the station boards: one row per flight, the facts of the open flight, and the list that keeps its place.
import React, { memo, useEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from '../i18n';
import { airportName } from '../utils/airportNames';
import { clock, delayText, flightKey } from '../utils/flightBoard';
import { madridDay } from '../utils/operatorNotices';
import { useKeepPlace } from '../utils/keepPlace';
import { CANCELLED_NAME_STYLE, cancelledWordStyle, countdownHeat } from '../utils/countdownHeat';
import { ArrivalsHead } from './ArrivalsTableParts';

const AENA_PAGE = 'https://www.aena.es/es/infovuelos.html'; // Aena's own flight page (Spanish only; the English and Valencian addresses do not exist)
const LATE_MIN = 5; // under this a delay is noise
const NOTE_STYLE = { padding: '10px 16px', textAlign: 'center', fontSize: '.78rem', color: 'var(--text-secondary)', margin: 0 };
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };

const TONE = { boarding: 'good', lastcall: 'good', ready: 'good', approaching: 'good', air: 'good', landed: 'good', bags: 'good', delayed: 'warn', newgate: 'warn', diverted: 'warn' };
const LOGO_STYLE = { display: 'block', boxSizing: 'border-box', objectFit: 'contain', padding: 3, borderRadius: 7, background: '#fff' }; // white, or the dark logos vanish in the dark theme
const NUMBER_STYLE = { background: 'var(--accent-ui)', color: 'var(--bg-panel-solid)', fontSize: '.72rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', padding: '2px 6px', borderRadius: 6, whiteSpace: 'nowrap' };
// memo: the codeshare turn (every 3 s) re-renders only the rows that have codeshares, not the whole list.
const Row = memo(({ f, kind, shown, open, onToggle, theme }) => {
  const { t, language } = useTranslation();
  const cancelled = f.status === 'cancelled';
  const expected = !cancelled && f.expected != null && clock(f.expected) !== clock(f.scheduled) ? clock(f.expected) : null;
  const late = !cancelled && f.delay != null && f.delay >= LATE_MIN;
  const place = kind === 'departures' ? f.gate : f.belt;
  const names = [f.no, ...(f.also ?? [])];
  const city = airportName(f.iata, language, f.city);
  const key = flightKey(f);
  const id = `fb-d-${kind}-${key}`;
  const tone = TONE[f.status];
  const warn = countdownHeat(300, theme);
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
  const statusColour = cancelled ? cancelledWordStyle(theme) : { color: tone === 'good' ? countdownHeat(Infinity, theme) : tone === 'warn' ? warn : 'var(--text-primary)', fontWeight: 700 };
  const line2 = [
    place && <span key="place" style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{t(kind === 'departures' ? 'flights.gate' : 'flights.belt')} {place}</span>,
    <span key="status" style={{ fontWeight: 700, ...statusColour }}>{t(`flights.status.${f.status}`)}</span>,
    turn,
  ].filter(Boolean);
  const shade = open ? { background: 'var(--bg-hover)' } : undefined;
  return (
    <>
    <tr className="station-arrival-row" data-key={key} data-open={open || undefined} onClick={() => onToggle(key)}
      style={{ borderTop: '1px solid var(--border-color)', height: 44, cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none', ...shade }}>
      <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
        <span className="visually-hidden">{t('flights.airline')}</span>
        <img src={`/airlines/${f.no.slice(0, 2)}.png`} alt="" width={32} height={32} loading="lazy" decoding="async" style={LOGO_STYLE} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
      </td>
      <td style={{ padding: '4px 6px 4px 8px', width: '100%', maxWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px' }}>
          <button type="button" className="fb-open" style={{ fontWeight: 600, fontSize: '.98rem', color: 'var(--text-primary)', ...(cancelled && CANCELLED_NAME_STYLE) }} aria-expanded={open} aria-controls={open ? id : undefined}
            aria-label={t(kind === 'departures' ? 'flights.detailsTo' : 'flights.detailsFrom', { no: f.no, city, time: clock(f.scheduled) })}>{city}</button>
          <span style={NUMBER_STYLE}>{f.no}</span>
        </div>
        <div style={{ fontSize: '.78rem', color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{line2.map((part, i) => <React.Fragment key={i}>{i > 0 && ' · '}{part}</React.Fragment>)}</div>
      </td>
      <td className="station-arrival-due" style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: late ? warn : 'var(--text-primary)', ...(expected && { display: 'inline-flex', alignItems: 'center', gap: 5 }) }}>
          {expected ? <><span style={{ width: 'min-content', whiteSpace: 'normal', fontSize: '.66rem', lineHeight: 1.05 }}>{t('flights.newTime')} </span>{expected}</> : clock(f.scheduled)}
        </div>
        {(expected || late) && (
          <div style={{ fontSize: '.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            <span className="visually-hidden">{t('flights.scheduled')} </span>{clock(f.scheduled)}
            {late && <span style={{ color: warn, fontWeight: 800 }}> +{delayText(f.delay)}</span>}
          </div>
        )}
      </td>
    </tr>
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

export default function Board({ kind, board, now, flights, query, other, openKey, onToggle, onShowOther, shown, theme, warn }) {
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
          <table className="station-arrivals-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{title}</caption>
            <ArrivalsHead t={t} labels={[<span key="airline" className="visually-hidden">{t('flights.airline')}</span>, t(kind === 'departures' ? 'flights.to' : 'flights.from'), t('flights.time')]} />
            <tbody>
              {flights.map((f, i) => (
                <React.Fragment key={flightKey(f)}>
                  {i === tomorrowAt && <tr><th colSpan={3} scope="colgroup" style={{ padding: '6px 6px 2px', textAlign: 'left', fontSize: '.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{t('flights.tomorrow', { date })}</th></tr>}
                  <Row f={f} kind={kind} shown={f.also?.length ? shown : 0} open={flightKey(f) === openKey} onToggle={onToggle} theme={theme} />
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
