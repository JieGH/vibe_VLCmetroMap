// Shared data loading for the Renfe boards (#216, #217): the 10 s clock, the bundled timetable, and the live delay and platform
// refreshed every RENFE_CACHE_TTL_MS. Failures leave the empty answer, so rows stay "scheduled" (ADR-0020 decision 16).
import { useState, useEffect, useMemo } from 'react';
import { renfeBoardRows } from '../services/renfeBoard';
import { fetchRenfeTrains, fetchRenfeSalidas, RENFE_CACHE_TTL_MS } from '../services/renfeLiveService';
import { loadRenfeTimetable } from '../services/stationTimetableData';

export const secondsOfDay = (d) => ((d.getHours() < 4 ? d.getHours() + 24 : d.getHours()) * 60 + d.getMinutes()) * 60 + d.getSeconds();

// rows is null until the timetable has loaded.
export const useRenfeBoard = (stationId, lines) => {
  const lineKey = (lines ?? []).join(',');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);
  const [timetable, setTimetable] = useState(null);
  useEffect(() => {
    let alive = true;
    loadRenfeTimetable(lineKey ? lineKey.split(',') : []).then((d) => { if (alive) setTimetable(d); }).catch(() => {});
    return () => { alive = false; };
  }, [lineKey]);
  const [live, setLive] = useState({ trains: [], salidas: [] });
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetchRenfeTrains().then((trains) => alive && setLive((p) => ({ ...p, trains })));
      fetchRenfeSalidas(stationId).then((salidas) => alive && setLive((p) => ({ ...p, salidas })));
    };
    load();
    const id = setInterval(load, RENFE_CACHE_TTL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [stationId]);
  const rows = useMemo(
    () => (timetable ? renfeBoardRows({ timetable, stationId, now: new Date(now), trains: live.trains, salidas: live.salidas }) : null),
    [timetable, stationId, now, live],
  );
  return { rows, nowSec: secondsOfDay(new Date(now)) };
};
