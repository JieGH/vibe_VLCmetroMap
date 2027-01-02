// Asks our /api/service-status when the app opens, when it comes back to the screen and every 5 minutes while visible; never in the
// background, and nothing waits for it (#293, ADR-0026). Returns the last good `networks` object, kept on the device for the next
// start (#573, ADR-0040 decision 6), or null without one. How old it may be is usableEntry's rule, on each network's `checkedAt`.
import { useMemo, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { isFlightBoardOff, setFlightBoardOff } from './flightBoardOff';
import { serviceStatusOn } from '../utils/serviceStatusSwitch';
import { usableEntry, noticesAt, noticesBySeriousness, lineMarks, serviceDayKey } from '../utils/operatorNotices';
import { stopNoticesAt } from '../utils/stopNotices';

export const POLL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 10_000;

export async function fetchServiceStatus(fetchFn = fetch) {
  const url = Capacitor.isNativePlatform() ? 'https://xarxa.net/api/service-status' : '/api/service-status';
  // Not AbortSignal.timeout: older WebViews lack it, and a hung request would then stop all later polls.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`service-status ${res.status}`);
    const body = await res.json();
    if (!body?.networks || typeof body.networks !== 'object') throw new Error('service-status: not the expected answer');
    setFlightBoardOff(body.flightBoard === false); // the one other field the answer carries: the server's off switch of the Flight Board (#303)
    return body.networks;
  } finally { clearTimeout(timer); }
}

// The last good answer, kept on the device.
const KEY = 'xarxa_notices';
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const readable = (entry) => Array.isArray(entry?.notices) && entry.notices.every((n) => Array.isArray(n?.lines) && isObject(n.texts));
const savedNetworks = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    // A damaged network stays as No data: a missing one would mean "switched off" (the airport's tab).
    if (!isObject(saved)) return null;
    if (isFlightBoardOff()) delete saved.airport; // "off" may have come from /api/flights after this answer was saved
    return Object.fromEntries(Object.entries(saved).map(([n, e]) => [n, readable(e) ? e : { checkedAt: null, notices: null }]));
  } catch { return null; }
};
const save = (networks) => {
  try { localStorage.setItem(KEY, JSON.stringify(networks)); } catch {
    try { localStorage.removeItem(KEY); } catch { /* blocked */ } // full: an older answer must not come back in place of this one
  }
};

// One answer for the whole app (ADR-0033, decision 18): the first user starts the poll, the last one ends it.
// Read at the first render that asks, not at import, so `now` is the present one.
let state = null;
const snapshot = () => (state ??= { networks: serviceStatusOn() ? savedNetworks() : null, now: Date.now() });
const listeners = new Set();
let session = null;

function startPolling() {
  const own = {};
  session = own;
  let busy = false;
  const load = async () => {
    if (document.visibilityState === 'hidden' || busy) return;
    busy = true;
    let next = null;
    try {
      next = await fetchServiceStatus();
      save(next);
    } catch {
      // keep the last answer; the new `now` lets the 60-minute rule look at it again
    }
    busy = false;
    if (session !== own) return;
    state = { networks: next ?? snapshot().networks, now: Date.now() };
    listeners.forEach((l) => l());
  };
  const timer = setInterval(load, POLL_MS);
  document.addEventListener('visibilitychange', load); // not also `focus`: coming back fires both, and each alt-tab would ask twice
  load();
  own.stop = () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', load);
  };
}

const subscribe = (listener) => {
  if (!serviceStatusOn()) return () => {};
  listeners.add(listener);
  if (!session) startPolling();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    session.stop();
    session = null;
    state = null;
  };
};
const noSubscribe = () => () => {};

/** `wanted` false: this user needs nothing, so it neither starts nor keeps the poll. */
export const useServiceStatus = (wanted = true) => useSyncExternalStore(wanted ? subscribe : noSubscribe, snapshot, snapshot);

/** One network's listed notices for a board of `lines`; none with No data or switched off. Nothing is asked unless `wanted`: by
 *  default when there are lines. */
export function useNotices(network, lines, now, wanted = lines.length > 0) {
  const { networks } = useServiceStatus(wanted);
  return wanted ? usableEntry(networks?.[network], now)?.notices : undefined;
}

const withToday = (current, today) => [...current, ...today.filter((n) => !current.some((c) => c.id === n.id))];

/** The notices about the stop `place` itself (stopNoticesAt), now or later today, read again per answer and per minute. */
export function useStopNotices(network, place, now) {
  const list = useNotices(network, [], now, Boolean(place));
  const minute = Math.floor(now / 60_000);
  return useMemo(() => withToday(stopNoticesAt(list, network, place, now), stopNoticesAt(list, network, place, now, { day: serviceDayKey(now) })), [list, network, place, minute]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** What noticesAt says counts now: read again per answer and per minute, not on each one-second tick. */
export function useCurrentNotices(network, lines, now, { firstTrain, anyAge } = {}) {
  const list = useNotices(network, lines, now);
  const minute = Math.floor(now / 60_000);
  const key = lines.join();
  return useMemo(
    () => noticesAt(list, lines, now, { firstTrain, anyAge }),
    [list, key, minute, firstTrain, anyAge], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** For the Board Status Button of a live tab: what counts now (`current`) and what the Timetable says of today, so a detour that starts at 10:00
 *  is there at 09:00 too (#525). */
export function useTodayNotices(network, lines, now, current) {
  const list = useNotices(network, lines, now);
  const minute = Math.floor(now / 60_000);
  const key = lines.join();
  return useMemo(
    () => noticesBySeriousness(withToday(current, noticesAt(list, lines, now, { day: serviceDayKey(now) }))),
    [list, key, minute, current], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** The Line Mark of each of `lines` of one network that has one now. */
export function useLineMarks(network, lines, now) {
  const current = useCurrentNotices(network, lines, now);
  return useMemo(() => lineMarks(current), [current]);
}
