// Shared data loading for the Renfe boards (#216, #217): the 10 s clock, the bundled timetable, and the live delay and platform
// refreshed every RENFE_CACHE_TTL_MS. Failures leave the empty answer, so rows stay "scheduled" (ADR-0020 decision 16).
// A board or card that says when its feed is down (`sayDown`, ADR-0039) asks through the series of tries instead.
import { useState, useEffect, useMemo, useRef } from 'react';
import { renfeBoardRows } from '../services/renfeBoard';
import { fetchRenfeTrains, fetchRenfeSalidas, cancelledTrainNumbers, RENFE_CACHE_TTL_MS } from '../services/renfeLiveService';
import { loadRenfeTimetable, loadRenfeLongDistance } from '../services/stationTimetableData';
import { serviceDayOf } from '../services/stationTimetable';
import { secondsOfDay } from './renfeBoardTime';
import { visibleInterval } from './visibleInterval';
import { feedIsDown, useFeedSeries } from './useFeedSeries';

/** Stations remembered as down, Departures and Arrivals apart. */
export const renfeOutages = new Map();

const REFUSALS = ['blocked', 'rate-limited'];
// An answer without trains is a good one, so a good answer has no rows and is never "over".
const verdict = (...failures) => (failures.every(Boolean)
  ? Object.assign([], { fetchError: true, noRetry: failures.some((f) => REFUSALS.includes(f)) })
  : []);
const yes = async () => true;
// A feed that is down shows no delay; the platforms of its last answer stay.
const untimed = ({ trains, salidas }) => ({
  trains: trains.map((t) => ({ ...t, delaySec: 0, nextArrival: undefined })),
  salidas: salidas.map((s) => ({ ...s, delaySec: null })),
});
const NOTHING = { trains: [], salidas: [] };

// rows is null until the timetable has loaded. `arrivals`: the rows of the Arrivals tab (#464).
// `withLongDistance`: add the bundled long-distance trains (#465); their file is fetched only then. longDistanceEnded: today is past its last day.
export const useRenfeBoard = (stationId, lines, { arrivals = false, withLongDistance = false, sayDown = false } = {}) => {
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
  const asking = useRef(stationId); // a late answer of the station before is dropped
  useEffect(() => { asking.current = stationId; }, [stationId]);
  // Resolves to the failure of each of the two sources, null where it answered.
  const load = (force = false) => {
    const failed = [null, null];
    const keep = (next) => { if (asking.current === stationId) setLive((p) => ({ ...p, ...next() })); };
    const trains = fetchRenfeTrains({ force, report: (f) => { failed[0] = f; } }).then((t) => { keep(() => ({ trains: t, cancelled: cancelledTrainNumbers() })); return failed[0]; });
    const salidas = fetchRenfeSalidas(stationId, { force, report: (f) => { failed[1] = f; } }).then((s) => { keep(() => ({ salidas: s })); return failed[1]; });
    return [trains, salidas];
  };
  useEffect(() => {
    if (sayDown) return undefined;
    load();
    return visibleInterval(load, RENFE_CACHE_TTL_MS);
  }, [stationId, sayDown]); // eslint-disable-line react-hooks/exhaustive-deps
  const departuresKey = `${stationId}|departures`;
  const key = arrivals ? `${stationId}|arrivals` : departuresKey;
  // Departures is down only with GTFS-RT down too, and that is all Arrivals has: it opens down (not the other way round).
  if (sayDown && arrivals && renfeOutages.has(departuresKey)) renfeOutages.set(key, false);
  const series = useFeedSeries(sayDown ? {
    id: `renfe|${key}`, key, outages: renfeOutages, period: RENFE_CACHE_TTL_MS,
    ask: (again) => {
      const [trains, salidas] = load(again);
      // A departure says nothing about an arrival, so Arrivals has one source.
      // GTFS-RT back means Departures has a source again too.
      return arrivals ? trains.then((t) => { if (!t) renfeOutages.delete(departuresKey); return verdict(t); }) : Promise.all([trains, salidas]).then((f) => verdict(...f));
    },
  } : null, yes);
  const down = sayDown && feedIsDown(series);
  const offline = down && series.offline;
  const [avld, setAvld] = useState(null);
  useEffect(() => {
    let alive = true;
    if (withLongDistance) loadRenfeLongDistance().then((d) => { if (alive) setAvld(d); }).catch(() => {});
    return () => { alive = false; };
  }, [withLongDistance]);
  // While down nothing new is heard: a cancellation holds as long as the answer that gave it is recent.
  const cancelled = down ? cancelledTrainNumbers() : live.cancelled;
  const rowsOf = (towards) => {
    if (!timetable) return null;
    const longDistance = withLongDistance && avld?.stations[stationId] ? { first: avld.first, rows: avld.stations[stationId] } : undefined;
    const heard = !down ? live : offline ? NOTHING : untimed(live);
    return renfeBoardRows({ timetable, stationId, now: new Date(now), trains: heard.trains, salidas: heard.salidas, cancelled, arrivals: towards, longDistance });
  };
  const rows = useMemo(() => rowsOf(arrivals), [timetable, stationId, now, live, down, offline, arrivals, withLongDistance, avld]); // eslint-disable-line react-hooks/exhaustive-deps
  const longDistanceEnded = withLongDistance && Boolean(avld) && serviceDayOf(new Date(now)).key > avld.lastDay;
  // other(): the rows of the list that is not shown, for the search's offer (#473).
  return { rows, other: () => rowsOf(!arrivals), nowSec: secondsOfDay(new Date(now)), cancelled, longDistanceEnded, down, offline };
};
