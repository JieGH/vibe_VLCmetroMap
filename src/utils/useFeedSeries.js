// The retry series of one open place (ADR-0038): one try, 3 retries 3 s apart, then one try a minute.
// The store's other callers (sweep, map, planner) keep their own two attempts and never come here.
import { useEffect, useState } from 'react';
import arrivalStore, { ARRIVAL_CHECK_MS } from '../services/arrivalStore';

export const FEED_RETRIES = 3;
export const FEED_RETRY_MS = 3000;
export const FEED_OUTAGE_MS = 60000;

const START = { settled: false, failed: false, spent: false, offline: false };

/** The one answer to "is the feed down?", read by the line and the rows alike. A place with live rows keeps them until the retries are spent. */
export const feedIsDown = (series, liveRows) => series.failed && (series.spent || liveRows === 0);

/** Watches one Station until the returned function is called. */
export const watchFeed = (station, onChange) => {
  const key = arrivalStore.getStationKey(station);
  let state = { ...START, offline: navigator.onLine === false };
  let failures = 0;
  let failedAt = 0;
  let lastTry = 0;
  let run = 0; // an answer to anything but the latest try is ignored
  let timer;

  const publish = (next) => { state = { ...state, ...next }; onChange(state); };
  const later = (ms) => { clearTimeout(timer); if (!document.hidden) timer = setTimeout(attempt, ms); };
  const good = () => {
    failures = 0;
    publish({ settled: true, failed: false, spent: false });
    later(ARRIVAL_CHECK_MS);
  };
  const bad = (noRetry) => {
    failures = noRetry ? FEED_RETRIES + 1 : failures + 1;
    if (!state.failed) failedAt = Date.now();
    // `spent` lasts until a good answer: a new series must not bring older live times back.
    publish({ settled: true, failed: true, spent: state.spent || failures > FEED_RETRIES });
    later(failures > FEED_RETRIES ? FEED_OUTAGE_MS : FEED_RETRY_MS);
  };
  function attempt() {
    clearTimeout(timer);
    const mine = ++run;
    lastTry = Date.now();
    const asked = navigator.onLine === false
      ? Promise.resolve({ fetchError: true }) // nothing to send
      : arrivalStore.getStationArrivals(station, { attempts: 1 });
    asked.then(
      (res) => { if (mine === run) { if (res.fetchError) bad(res.noRetry); else good(); } },
      () => { if (mine === run) bad(); },
    );
  }

  const onVisibility = () => {
    if (document.hidden) { clearTimeout(timer); return; }
    run += 1;
    failures = 0;
    publish({ settled: false });
    later(Math.max(0, lastTry + FEED_RETRY_MS - Date.now())); // quick hide and show cannot flood a failing server
  };
  const onOnline = () => { publish({ offline: false }); failures = 0; attempt(); };
  const onOffline = () => { publish({ offline: true }); if (!state.failed) attempt(); };
  // The sweep may hear the Station between two of our tries.
  const unsubscribe = arrivalStore.subscribe(() => {
    if (state.failed && arrivalStore.memory.get(key)?.fetchedAt > failedAt) { run += 1; good(); }
  });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  publish({});
  attempt();

  return () => {
    run += 1;
    clearTimeout(timer);
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
};

export const useFeedSeries = (station) => {
  const id = station ? arrivalStore.getStationKey(station) : null;
  const [series, setSeries] = useState({ id: null, ...START });
  // Keyed by id, not object: a location hub refreshed in place keeps its series.
  useEffect(() => {
    if (!id) return undefined;
    return watchFeed(station, (next) => setSeries({ id, ...next }));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return series.id === id ? series : START;
};
