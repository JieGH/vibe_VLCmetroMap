// Shared data loading for the Renfe boards (#216, #217): the 10 s clock, the bundled timetable, and the live delay and platform
// refreshed every RENFE_CACHE_TTL_MS. Failures leave the empty answer, so rows stay "scheduled" (ADR-0020 decision 16).
import { useState, useEffect, useMemo } from 'react';
import { renfeBoardRows } from '../services/renfeBoard';
import { fetchRenfeTrains, fetchRenfeSalidas, cancelledTrainNumbers, RENFE_CACHE_TTL_MS } from '../services/renfeLiveService';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';
import { serviceDayOf } from '../services/stationTimetable';
import { secondsOfDay } from './renfeBoardTime';
import { visibleInterval } from './visibleInterval';

// rows is null until the timetable has loaded. `arrivals`: the rows of the Arrivals tab (#464).
// `withLongDistance`: add the bundled long-distance trains (#465); their file is fetched only then. longDistanceEnded: today is past its last day.
export const useRenfeBoard = (stationId, lines, arrivals = false, withLongDistance = false) => {
  const lineKey = (lines ?? []).join(',');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    return visibleInterval(() => setNow(Date.now()), 10000);
  }, []);
  const [timetable, setTimetable] = useState(null);
  useEffect(() => {
    let alive = true;
    loadRenfeTimetable(lineKey ? lineKey.split(',') : []).then((d) => { if (alive) setTimetable(d); }).catch(() => {});
    return () => { alive = false; };
  }, [lineKey]);
  const [live, setLive] = useState({ trains: [], salidas: [], cancelled: new Set() });
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetchRenfeTrains().then((trains) => alive && setLive((p) => ({ ...p, trains, cancelled: cancelledTrainNumbers() })));
      fetchRenfeSalidas(stationId).then((salidas) => alive && setLive((p) => ({ ...p, salidas })));
    };
    load();
    const stop = visibleInterval(load, RENFE_CACHE_TTL_MS);
    return () => { alive = false; stop(); };
  }, [stationId]);
  const [avld, setAvld] = useState(null);
  useEffect(() => {
    let alive = true;
    if (withLongDistance) loadRenfeLongDistance().then((d) => { if (alive) setAvld(d); }).catch(() => {});
    return () => { alive = false; };
  }, [withLongDistance]);
  const rowsOf = (towards) => {
    if (!timetable) return null;
    const longDistance = withLongDistance && avld?.stations[stationId] ? { first: avld.first, rows: avld.stations[stationId] } : undefined;
    return renfeBoardRows({ timetable, stationId, now: new Date(now), trains: live.trains, salidas: live.salidas, cancelled: live.cancelled, arrivals: towards, longDistance });
  };
  const rows = useMemo(() => rowsOf(arrivals), [timetable, stationId, now, live, arrivals, withLongDistance, avld]); // eslint-disable-line react-hooks/exhaustive-deps
  const longDistanceEnded = withLongDistance && Boolean(avld) && serviceDayOf(new Date(now)).key > avld.lastDay;
  // other(): the rows of the list that is not shown, for the search's offer (#473).
  return { rows, other: () => rowsOf(!arrivals), nowSec: secondsOfDay(new Date(now)), cancelled: live.cancelled, longDistanceEnded };
};
