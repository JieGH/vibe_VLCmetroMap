// The airport's Timetable (#468, ADR-0032): the planned flights of a chosen day under the controls of the station timetable.
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from '../i18n';
import StationTimetable, { TimetableSwitch } from './StationTimetable';
import { FlightLogo } from './FlightList';
import BoardRow from './BoardRow';
import { airportName } from '../utils/airportNames';
import { flightMatches } from '../utils/flightSearch';
import { clock, FLIGHT_BACK } from '../utils/flightBoard';
import { madridDay } from '../utils/operatorNotices';

const DAYS = 8;
const CHIPS = ['now']; // no First and Last at the airport (owner, 2026-12-28)
const ERRORS = { off: 'flights.off', nodata: 'flights.ttNoData', offline: 'flights.ttOffline' };
const TEXT_STYLE = { padding: 20, textAlign: 'center', color: 'var(--text-secondary)', margin: 0 };
const minutesOf = (ms) => { const [h, m] = clock(ms).split(':'); return h * 60 + Number(m); };
// Every number with the time: tomorrow's flight has the same number.
const keysOf = (f) => [f.no, ...(f.also ?? [])].map((no) => `${no}-${f.scheduled}`);

export default function FlightTimetable({ timetable, arrivals, onArrivals, live, query, now }) {
  const { t, language } = useTranslation();
  const today = madridDay(now);
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => {
    const key = new Date(Date.parse(`${today}T00:00Z`) + i * 864e5).toISOString().slice(0, 10);
    const [y, m, d] = key.split('-');
    return { key, date: new Date(y, m - 1, d) };
  }), [today]);
  const byDay = useMemo(() => {
    const map = new Map();
    for (const f of timetable?.flights ?? []) {
      const key = madridDay(f.scheduled);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ ...f, min: minutesOf(f.scheduled) });
    }
    return map;
  }, [timetable]);
  const rows = useMemo(() => {
    const cache = new Map();
    return (key) => {
      if (!cache.has(key)) cache.set(key, (byDay.get(key) ?? []).filter((f) => flightMatches(f, query)));
      return cache.get(key);
    };
  }, [byDay, query]);
  // A string, so the list is drawn again only when a cancellation changes, not at every poll.
  const cancelKey = (live ?? []).filter((f) => f.status === 'cancelled').flatMap(keysOf).join();
  const list = useCallback((dayKey, shown) => {
    const message = (text) => <p role="status" style={TEXT_STYLE}>{text}</p>;
    if (!timetable) return message(t('flights.ttLoading'));
    if (timetable.error) return message(t(ERRORS[timetable.error]));
    const cancelled = new Set(cancelKey.split(','));
    return (
      <>
        {shown.length > 0 ? (
          <table className="station-arrivals-table board-table" style={{ borderCollapse: 'collapse', fontSize: '.98rem' }}>
            <caption className="visually-hidden">{t(arrivals ? 'flights.arrivals' : 'flights.departures')}</caption>
            <colgroup><col /><col style={{ width: 0 }} /><col style={{ width: '4.9rem' }} /></colgroup>
            {/* The visible heading line is in the bar above, with the switch. */}
            <thead><tr><th scope="col" style={{ padding: 0 }}><span className="visually-hidden">{t(arrivals ? 'flights.from' : 'flights.to')}</span></th><th aria-hidden="true" style={{ padding: 0 }} /><th scope="col" style={{ padding: 0 }}><span className="visually-hidden">{t('flights.time')}</span></th></tr></thead>
            {shown.map((f, i) => {
              const off = keysOf(f).some((k) => cancelled.has(k));
              return (
                <tbody key={`${f.no}-${f.scheduled}`} data-tt-row={i}>
                  <BoardRow node={<FlightLogo no={f.no} />} name={airportName(f.iata, language, f.city)} number={[f.no, ...f.also].join(' / ')} cancelled={off}
                    labels={off ? [{ role: 'off', text: t('flights.status.cancelled') }] : []} time={{ big: clock(f.scheduled) }} />
                </tbody>
              );
            })}
          </table>
        ) : message(query ? t('flights.noMatch', { q: query.trim() }) : t('flights.ttEmptyDay'))}
        <p style={{ ...TEXT_STYLE, padding: '10px 16px', fontSize: '.78rem' }}>{t('flights.credit')}</p>
      </>
    );
  }, [timetable, cancelKey, arrivals, query, language, t]);

  const heading = <TimetableSwitch arrivals={arrivals} onChange={onArrivals} />;
  return (
    <StationTimetable now={now} plan={{ days, message: null, rows, filters: [], list, listKey: `${arrivals}|${query}`, heading, chips: CHIPS, nowMin: minutesOf(now), back: FLIGHT_BACK }} />
  );
}
