// Asks our /api/service-status when the app opens, when it comes back to the screen and every 5 minutes while visible; never in the
// background, and nothing waits for it (#293, ADR-0026). Returns the last good `networks` object, kept on the device for the next
// start (#573, ADR-0040 decision 6), or null without one. How old it may be is usableEntry's rule, on each network's `checkedAt`.
// When our server does not answer, a native app reads the notices of Metrovalencia, MetroBus,
// Renfe and the airport itself, and EMT's while its tab is open (#574, #575, #580, #582, ADR-0040).
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { isFlightBoardOff, setFlightBoardOff } from './flightBoardOff';
import { askServer } from './serverAnswer';
import { serviceStatusOn } from '../utils/serviceStatusSwitch';
import { directReadOn } from '../utils/directReadSwitch';
import { NETWORKS, usableEntry, noticesAt, noticesBySeriousness, lineMarks, serviceDayKey } from '../utils/operatorNotices';
import { DEFAULT_TTL_MS, NO_DATA } from '../utils/networkEntry';
import { stopNoticesAt } from '../utils/stopNotices';

export const POLL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 10_000;

const isStatus = (body) => Boolean(body?.networks) && typeof body.networks === 'object';
const statusBody = (text) => {
  try {
    const body = JSON.parse(text);
    return isStatus(body) ? body : null;
  } catch { return null; }
};
const heard = (body) => {
  setFlightBoardOff(body.flightBoard === false); // the one other field the answer carries: the server's off switch of the Flight Board (#303)
  return body.networks;
};

/** Our server's `networks`. Throws without a good answer; where there is a Direct Read, gives null when the server did not answer. */
export async function fetchServiceStatus(fetchFn = fetch) {
  const native = Capacitor.isNativePlatform();
  const url = native ? 'https://xarxa.net/api/service-status' : '/api/service-status';
  if (native && directReadOn()) {
    const answer = await askServer(url, { timeoutMs: TIMEOUT_MS, isOurs: statusBody });
    if (!answer) return null;
    if (!answer.ok) throw new Error('service-status: refused');
    return heard(statusBody(answer.text));
  }
  // Not AbortSignal.timeout: older WebViews lack it, and a hung request would then stop all later polls.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`service-status ${res.status}`);
    const body = await res.json();
    if (!isStatus(body)) throw new Error('service-status: not the expected answer');
    return heard(body);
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
    return Object.fromEntries(Object.entries(saved).map(([n, e]) => [n, readable(e) ? e : NO_DATA]));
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
let oursAt = 0; // our server's last good answer: nothing read directly before it is shown, also not a kept read
let emtLanguage = null; // the app's language while the EMT tab is on screen

// A network read directly takes its own place only, and not that of saved notices that can still be shown and are no older than its newest
// part: the entry's own time is its oldest part's, which may be a lift page kept for 10 minutes while the incidents are new. With nothing
// saved, the other networks are No data; the airport stays out while the Flight Board is off, as a missing key means "switched off".
const withDirect = (networks, network, entry, newest) => {
  if (network === 'airport' && isFlightBoardOff()) return null; // "off" heard while Aena was read
  const base = networks ?? Object.fromEntries(NETWORKS.filter((n) => n !== 'airport' || !isFlightBoardOff()).map((n) => [n, NO_DATA]));
  const had = usableEntry(base[network], Date.now());
  return had && Date.parse(had.checkedAt) >= newest ? null : { ...base, [network]: entry };
};

// The operators' readers are loaded only here, so the start is no heavier.
const readDirect = async (read) => {
  try {
    read(await import('./directNotices'));
  } catch { /* the saved notices stay */ }
};

function startPolling() {
  const own = {};
  session = own;
  let busy = false;
  let silent = false; // our server did not answer the last check
  const show = (networks) => {
    state = { networks, now: Date.now() };
    listeners.forEach((l) => l());
  };
  const put = (network, entry, newest) => {
    if (session !== own || Date.parse(entry.checkedAt) < oursAt) return;
    const networks = withDirect(snapshot().networks, network, entry, newest);
    if (!networks) return;
    save(networks);
    show(networks);
  };
  // EMT's page is big, so it is read only for its open tab, and not over notices under 10 minutes old (#582).
  own.readEmt = () => {
    if (!silent || !emtLanguage || document.visibilityState === 'hidden') return;
    const had = usableEntry(snapshot().networks?.emt, Date.now());
    if (had && Date.now() - Date.parse(had.checkedAt) < DEFAULT_TTL_MS) return;
    readDirect((direct) => { if (emtLanguage) direct.readEmtNotices(emtLanguage, put, oursAt); }); // the tab may have closed while it loaded
  };
  const load = async () => {
    if (document.visibilityState === 'hidden' || busy) return;
    busy = true;
    let next; // our server's networks; null: it did not answer, so the operators may be read; undefined: it refused or answered badly
    try {
      next = await fetchServiceStatus();
      if (next) {
        oursAt = Date.now();
        save(next);
      }
    } catch {
      // keep the last answer; the new `now` lets the 60-minute rule look at it again
    }
    busy = false;
    if (session !== own) return;
    silent = next === null;
    show(next ?? snapshot().networks);
    if (!silent || document.visibilityState === 'hidden') return;
    readDirect((direct) => direct.readNotices(put, oursAt)); // not awaited: a slow operator holds up no later check
    own.readEmt();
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

/** Says that the EMT tab is on screen, in `language`; null: it is not (#582). Needs the poll of useServiceStatus. */
export function useWantEmtNotices(language) {
  useEffect(() => {
    if (!language) return undefined;
    emtLanguage = language;
    session?.readEmt();
    return () => { emtLanguage = null; };
  }, [language]);
}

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
