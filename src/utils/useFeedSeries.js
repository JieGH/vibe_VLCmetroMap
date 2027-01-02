// The retry series of one open place (ADR-0038, ADR-0039): one try, 3 retries 3 s apart, then one try a minute.
// The store's other callers (sweep, map, planner) keep their own two attempts and never come here.
//
// A source is one feed of one place: `id` (the series' identity), `key` in `outages` (the Map that remembers it is down),
// `ask(askAgain, refresh)` (a retry; the timer of a good feed) resolving to the answer's rows (with `fetchError`, `noRetry`, `ranOut` on the array), an optional
// `subscribe` for answers heard by others, and `period`, the refresh of a good feed (none: it is not asked again).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import arrivalStore, { ARRIVAL_CHECK_MS } from '../services/arrivalStore';

export const FEED_RETRIES = 3;
export const FEED_RETRY_MS = 3000;
export const FEED_OUTAGE_MS = 60000;

const deviceOffline = () => globalThis.navigator?.onLine === false;
const subscribeOnline = (onChange) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => { window.removeEventListener('online', onChange); window.removeEventListener('offline', onChange); };
};
export const useDeviceOffline = () => useSyncExternalStore(subscribeOnline, deviceOffline, () => false);

/** The metro feed of one Station, from Arrival Memory or FGV. */
export const metroSource = (station) => {
  const key = arrivalStore.getStationKey(station);
  return {
    id: key, key, outages: arrivalStore.outages, subscribe: (listener) => arrivalStore.subscribe(listener), period: ARRIVAL_CHECK_MS,
    ask: (askAgain) => arrivalStore.getStationArrivals(station, { attempts: 1, skipEmptyMemory: askAgain }),
  };
};

/** What a board knows before its first answer. A place still in an outage opens in it. */
const startState = (source) => {
  const failed = Boolean(source?.outages.has(source.key));
  return { settled: failed, failed, empty: source?.outages.get(source.key) === true, offline: deviceOffline(), startedAt: Date.now() };
};

/** The one answer to "is the feed down?", read by the line and the rows alike: no live times, from the first try. */
export const feedIsDown = (series) => series.offline || series.failed;

/** Watches one source until the returned function is called. An answer without vehicles is a failed try, unless `isOver()` resolves true.
 *  A good answer is published as `rows`, a failed one as none: no old live times stay. */
export const watchFeed = (source, onChange, isOver = async () => false) => {
  const { key, outages } = source;
  let state = startState(source);
  let failures = 0;
  let lastTry = 0;
  let run = 0; // an answer to anything but the latest try is ignored
  let timer;

  const publish = (next) => { state = { ...state, ...next }; onChange(state); };
  const later = (ms, refresh) => { clearTimeout(timer); if (!document.hidden) timer = setTimeout(() => attempt(undefined, refresh), ms); };
  const good = (rows) => {
    failures = 0;
    outages.delete(key);
    publish({ settled: true, failed: false, empty: false, offline: deviceOffline(), ...(rows && { rows }) });
    clearTimeout(timer);
    if (source.period) later(Math.max(0, lastTry + source.period - Date.now()), true); // from the start of the try, or a check just inside the memory pause would ask early
  };
  const bad = (noRetry, empty = false) => {
    failures = noRetry ? FEED_RETRIES + 1 : failures + 1;
    outages.set(key, empty);
    publish({ settled: true, failed: true, empty, offline: deviceOffline(), rows: [] });
    later(failures > FEED_RETRIES ? FEED_OUTAGE_MS : FEED_RETRY_MS);
  };
  function attempt(askAgain = state.failed || failures > 0, refresh = false) {
    clearTimeout(timer);
    const mine = ++run;
    lastTry = Date.now();
    const asked = deviceOffline()
      ? Promise.resolve({ fetchError: true, noRetry: true }) // nothing to send, nothing to retry
      : source.ask(askAgain, refresh);
    asked.then(
      async (res) => {
        if (mine !== run) return;
        if (res.fetchError) { bad(res.noRetry); return; }
        const down = res.length === 0 && !(await isOver().catch(() => false)); // a timetable that cannot load says nothing is over
        if (mine !== run) return;
        if (down && res.ranOut) attempt(true); // the remembered trains have all left: only an answer from FGV decides
        else if (down) bad(false, true); else good(res);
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
  const unsubscribe = source.subscribe?.(() => {
    if (!state.failed) return;
    const empty = outages.get(key);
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
    unsubscribe?.();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
};

/** `source` may be null. With `watch` off nothing is sent; what is remembered of an outage still shows. */
export const useFeedSeries = (source, isOver, watch = true) => {
  const overRef = useRef(isOver); // read when an answer comes, so the latest notices count
  overRef.current = isOver;
  const id = source && watch ? source.id : null;
  const [series, setSeries] = useState({ id: null });
  // Keyed by id, not object: a location hub refreshed in place keeps its series.
  useEffect(() => {
    if (!id) return undefined;
    return watchFeed(source, (next) => setSeries({ id, ...next }), () => overRef.current());
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return id && series.id === id ? series : startState(source);
};
