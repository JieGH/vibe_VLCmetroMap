// The retry series of one open place (ADR-0038): one try, 3 retries 3 s apart, then one try a minute.
// The store's other callers (sweep, map, planner) keep their own two attempts and never come here.
import { useEffect, useRef, useState } from 'react';
import arrivalStore, { ARRIVAL_CHECK_MS } from '../services/arrivalStore';

export const FEED_RETRIES = 3;
export const FEED_RETRY_MS = 3000;
export const FEED_OUTAGE_MS = 60000;

const deviceOffline = () => globalThis.navigator?.onLine === false;

/** What a board knows before its first answer. A Station still in an outage opens in it. */
const startState = (key) => {
  const failed = arrivalStore.outages.has(key);
  return { settled: failed, failed, empty: arrivalStore.outages.get(key) === true, offline: deviceOffline(), startedAt: Date.now() };
};

/** The one answer to "is the feed down?", read by the line and the rows alike: no live times, from the first try. */
export const feedIsDown = (series) => series.offline || series.failed;

/** Watches one Station until the returned function is called. An answer without trains is a failed try, unless `isOver()` resolves true. */
export const watchFeed = (station, onChange, isOver = async () => false) => {
  const key = arrivalStore.getStationKey(station);
  let state = startState(key);
  let failures = 0;
  let lastTry = 0;
  let run = 0; // an answer to anything but the latest try is ignored
  let timer;

  const publish = (next) => { state = { ...state, ...next }; onChange(state); };
  const later = (ms) => { clearTimeout(timer); if (!document.hidden) timer = setTimeout(attempt, ms); };
  const good = () => {
    failures = 0;
    arrivalStore.outages.delete(key);
    publish({ settled: true, failed: false, empty: false, offline: deviceOffline() });
    later(Math.max(0, lastTry + ARRIVAL_CHECK_MS - Date.now())); // from the start of the try, or a check just inside the memory pause would ask early
  };
  const bad = (noRetry, empty = false) => {
    failures = noRetry ? FEED_RETRIES + 1 : failures + 1;
    arrivalStore.outages.set(key, empty);
    publish({ settled: true, failed: true, empty, offline: deviceOffline() });
    later(failures > FEED_RETRIES ? FEED_OUTAGE_MS : FEED_RETRY_MS);
  };
  function attempt(askAgain = state.failed || failures > 0) {
    clearTimeout(timer);
    const mine = ++run;
    lastTry = Date.now();
    const asked = deviceOffline()
      ? Promise.resolve({ fetchError: true, noRetry: true }) // nothing to send, nothing to retry
      : arrivalStore.getStationArrivals(station, { attempts: 1, skipEmptyMemory: askAgain });
    asked.then(
      async (res) => {
        if (mine !== run) return;
        if (res.fetchError) { bad(res.noRetry); return; }
        const down = res.length === 0 && !(await isOver().catch(() => false)); // a timetable that cannot load says nothing is over
        if (mine !== run) return;
        if (down && res.ranOut) attempt(true); // the remembered trains have all left: only an answer from FGV decides
        else if (down) bad(false, true); else good();
      },
      () => { if (mine === run) bad(); },
    );
  }

  const onVisibility = () => {
    if (document.hidden) { clearTimeout(timer); return; }
    run += 1;
    failures = 0;
    publish({ settled: state.failed, startedAt: Date.now() });
    later(Math.max(0, lastTry + FEED_RETRY_MS - Date.now())); // quick hide and show cannot flood a failing server
  };
  const onOnline = () => { failures = 0; publish({ startedAt: Date.now() }); later(0); }; // "offline" stays until that try answers; later() sends nothing while hidden
  const onOffline = () => { publish({ offline: true }); attempt(); };
  // The sweep may hear the Station between two of our tries.
  const unsubscribe = arrivalStore.subscribe(() => {
    if (!state.failed) return;
    const empty = arrivalStore.outages.get(key);
    if (empty === undefined) { run += 1; good(); }
    else if (empty !== state.empty) publish({ empty });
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

export const useFeedSeries = (station, isOver) => {
  const overRef = useRef(isOver); // read when an answer comes, so the latest notices count
  overRef.current = isOver;
  const id = station ? arrivalStore.getStationKey(station) : null;
  const [series, setSeries] = useState({ id: null });
  // Keyed by id, not object: a location hub refreshed in place keeps its series.
  useEffect(() => {
    if (!id) return undefined;
    return watchFeed(station, (next) => setSeries({ id, ...next }), () => overRef.current());
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return series.id === id ? series : startState(id);
};
