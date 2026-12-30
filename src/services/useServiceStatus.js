// Asks our /api/service-status when the app opens, when it comes back to the screen and every 5 minutes while visible; never in the
// background, and nothing waits for it (#293, ADR-0026). Returns the last good `networks` object, or null before the first answer.
import { useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { setFlightBoardOff } from './flightBoardOff';
import { serviceStatusOn } from '../utils/serviceStatusSwitch';
import { allNightsAt, usableEntry } from '../utils/operatorNotices';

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

// One answer for the whole app (ADR-0033, decision 18): the first user starts the poll, the last one ends it.
const EMPTY = () => ({ networks: null, now: Date.now() });
let state = EMPTY();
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
    } catch {
      // keep the last answer; the new `now` lets the 60-minute rule look at it again
    }
    busy = false;
    if (session !== own) return;
    state = { networks: next ?? state.networks, now: Date.now() };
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
    state = EMPTY();
  };
};
const noSubscribe = () => () => {};

/** `wanted` false: this user needs nothing, so it neither starts nor keeps the poll. */
export const useServiceStatus = (wanted = true) => useSyncExternalStore(wanted ? subscribe : noSubscribe, () => state, () => state);

/** The All-night Services listed for a Metro Station of these lines; none without a notice, with No data or switched off. */
export function useAllNights(lines, now) {
  const { networks } = useServiceStatus(lines.length > 0);
  return lines.length ? allNightsAt(usableEntry(networks?.metrovalencia, now)?.notices, lines.map(String), now) : [];
}
