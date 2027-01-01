// One network (EMT or MetroBus) of one bus stop (ADR-0039): its series of tries and, while its feed is down, its Scheduled Departures.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { emtOutages, fetchStopArrivals, getEmtDiverted, getEmtLastFailure, projectEmtArrivals } from '../services/emtArrivalService';
import {
  bundledMetrobusDepartures, fetchMetrobusArrivals, getMetrobusLastFailure, matchMetrobusLine, metrobusOutages, metrobusServiceEnded,
} from '../services/metrobusArrivalService';
import { loadMetrobusTimetable, loadStopTimetable } from '../services/stationTimetableData';
import { FILL_WINDOW_MIN, serviceDayOf, serviceEnded } from '../services/stationTimetable';
import { EMT, METROBUS, withNetwork } from '../services/journeyPlanner/legMode';
import { feedIsDown, useFeedSeries } from '../utils/useFeedSeries';
import { countdownRows, soonOrNextFive, useScheduledRows, useServiceEnded } from './StationTimetable';

const outagesOf = (network) => (network === METROBUS ? metrobusOutages : emtOutages);
export const busFailure = (network, code) => (network === METROBUS ? getMetrobusLastFailure : getEmtLastFailure)(code, 'est');
/** Is this stop remembered as without live buses on this network? */
export const busIsOut = (network, code) => outagesOf(network).has(code);
export const busHeard = (network, code) => outagesOf(network).delete(code);

/** Rows as a series' answer. A refusal or a 429 gets no quick retry. */
export const busAnswer = (network, code, rows) => {
  const kind = busFailure(network, code);
  return Object.assign(withNetwork(projectEmtArrivals(rows ?? []), network), kind && { fetchError: true, noRetry: kind === 'blocked' || kind === 'rate-limited' });
};

/** One request. A retry and the 20 s refresh must reach the network, not the 20 s cache. */
export const askBus = async (network, code, lines, again) => busAnswer(network, code, await (network === METROBUS
  ? fetchMetrobusArrivals(code, { lines, forceRefresh: again })
  : fetchStopArrivals(code, { forceRefresh: again || Boolean(busFailure(network, code)) })));

const subscribeOnline = (onChange) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => { window.removeEventListener('online', onChange); window.removeEventListener('offline', onChange); };
};
export const useDeviceOffline = () => useSyncExternalStore(subscribeOnline, () => globalThis.navigator?.onLine === false, () => false);

const named = (departures, lines) => departures.map((d) => ({ ...d, line: matchMetrobusLine(d.line, lines) })); // 161A -> 161, as the live rows
const loadBundle = async (code, lines) => named(bundledMetrobusDepartures(await loadMetrobusTimetable(lines), code, new Date()), lines);

/** The bundled MetroBus timetable of one stop for this Service Day: null while loading, 'error' when it cannot load. */
export const useBundledTimes = (code, lines, now, wanted) => {
  const lineKey = lines.join(',');
  const id = `${code}|${serviceDayOf(new Date(now)).key}|${lineKey}`; // another Service Day's list is dropped at once
  const [bundle, setBundle] = useState({});
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    loadBundle(code, lineKey.split(',')).then(
      (times) => { if (live) setBundle({ id, times }); },
      () => { if (live) setBundle({ id, times: 'error' }); },
    );
    return () => { live = false; };
  }, [id, code, lineKey, wanted]);
  return bundle.id === id ? bundle.times : null;
};

/**
 * `network` null: the stop is not asked on it. `fallback` are the live rows shown before the series' first answer, and `hasRows`
 * overrides what both say: while live rows show, no timetable loads.
 * `times` are the MetroBus departures the caller already holds (board: bundle or API); without them the bundle is read.
 */
export const useBusFeed = ({ network, code, lines, now, watch = true, ask, period, fallback, hasRows, times }) => {
  const mb = network === METROBUS;
  const source = network ? { id: `${network}|${code}`, key: code, outages: outagesOf(network), period, ask } : null;
  const isOver = async () => {
    if (mb) return metrobusServiceEnded(Array.isArray(times) && times.length ? times : await loadBundle(code, lines), new Date());
    const data = await loadStopTimetable(lines);
    return serviceEnded(data.lines, data.calendar, code, new Date());
  };
  const series = useFeedSeries(source, isOver, watch);
  const live = hasRows ?? Boolean((series.rows ?? fallback)?.length);
  const emtOver = useServiceEnded({ kind: 'bus', stopId: code, lineIds: network === EMT && !live ? lines : [], now });
  const bundle = useBundledTimes(code, lines, now, mb && times === undefined && (!live || feedIsDown(series)));
  const mbTimes = times === undefined ? bundle : times;
  const over = Boolean(network) && (mb ? Array.isArray(mbTimes) && metrobusServiceEnded(mbTimes, new Date(now)) : emtOver);
  // After an empty answer the line goes once "End of service" shows, without waiting for the next try.
  const down = Boolean(network) && feedIsDown(series) && !(over && series.empty && !series.offline);
  // From the last good answer only; `down` after an empty answer is a good one, after a failed try or offline it is not.
  const heard = (series.rows ?? fallback) != null;
  const diverted = network === EMT && heard && !series.offline && (!series.failed || series.empty) ? getEmtDiverted(code) : [];
  const emtScheduled = useScheduledRows({
    kind: 'bus', stopId: code, lineIds: network === EMT ? [...new Set([...lines, ...diverted])] : [], now,
    wanted: !mb && (down || diverted.length > 0),
  });
  const isDiverted = (r) => diverted.includes(String(r.line));

  let scheduled = null;
  if (down) {
    if (!mb) scheduled = emtScheduled;
    else if (mbTimes === 'error') scheduled = { rows: [], emptyKey: 'stationPanel.ttLoadError' };
    else if (mbTimes) {
      const { minutes } = serviceDayOf(new Date(now));
      const soon = mbTimes.filter((d) => d.min >= minutes && d.min <= minutes + FILL_WINDOW_MIN);
      scheduled = { rows: countdownRows(soonOrNextFive(soon, mbTimes, now), now), emptyKey: 'stationPanel.ttNoMoreBus' };
    }
  }
  // While the feed works, only the diverted lines take timetable rows: those of the next 2 h.
  const timetable = down ? scheduled?.rows ?? []
    : diverted.length ? (emtScheduled?.rows ?? []).filter((r) => isDiverted(r) && r.seconds <= FILL_WINDOW_MIN * 60) : [];
  return {
    network, name: mb ? 'MetroBus' : 'EMT', series, over, down, offline: series.offline, empty: series.empty,
    loading: down && !scheduled, emptyKey: scheduled?.emptyKey, diverted,
    // Timetable rows, shaped like a bus row; `scheduled` puts the calendar sign before the time, `diverted` the question mark.
    rows: withNetwork(timetable.map((r) => ({ ...r, dueSeconds: r.seconds, scheduled: true, isLive: false, ...(isDiverted(r) && { diverted: true }) })), network),
  };
};
