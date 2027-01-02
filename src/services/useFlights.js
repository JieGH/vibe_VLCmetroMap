// Asks /api/flights for the Flight Board (#303, ADR-0027) while the board is open: at once, every 30 s while the screen is visible and on
// coming back to it; never in the background and never two requests at once. Native apps call xarxa.net. When it does not answer,
// they read the airport's Timetable from Aena themselves (#572, ADR-0040), never the boards.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { isFlightBoardOff, setFlightBoardOff } from './flightBoardOff';
import { askServer, keptReads, withinTime } from './serverAnswer';
import { readTimetable } from '../utils/flightTimetable';
import { directReadOn } from '../utils/directReadSwitch';
import { DESKTOP_USER_AGENT } from '../utils/userAgent';
import { askAena, isWholeList } from '../../server/flights/askAena.js';

export const POLL_MS = 30_000;
export const KEEP_MS = 10 * 60_000; // the last answer is shown without a connection for this long (decision 17)
const TIMEOUT_MS = 10_000;

const isBoard = (b) => b && typeof b === 'object' && 'checkedAt' in b && 'flights' in b;

const apiUrl = (path) => `${Capacitor.isNativePlatform() ? 'https://xarxa.net' : ''}/api/${path}`;

export async function fetchFlights(fetchFn = fetch) {
  // Not AbortSignal.timeout: older WebViews lack it, and a hung request would then stop all later polls.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(apiUrl('flights'), { signal: ctl.signal });
    if (!res.ok) throw new Error(`flights ${res.status}`);
    const body = await res.json();
    if (body?.off !== true && !(isBoard(body?.departures) && isBoard(body?.arrivals))) throw new Error('flights: not the expected answer');
    return body;
  } finally { clearTimeout(timer); }
}

/** `boards`: the last good { departures, arrivals } or null; `offline`: the last poll failed; `now` moves with each poll, for onBoard(). */
export function useFlights() {
  const [state, setState] = useState({ boards: null, at: 0, offline: false });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let alive = true;
    let busy = false;
    const load = async () => {
      if (document.visibilityState === 'hidden' || busy) return;
      busy = true;
      try {
        const body = await fetchFlights();
        if (!alive) return;
        setFlightBoardOff(body.off === true);
        setState(body.off === true ? { boards: null, at: 0, offline: false } : { boards: body, at: Date.now(), offline: false });
      } catch {
        if (alive) setState((s) => ({ ...s, offline: true }));
      } finally {
        if (alive) setNow(Date.now());
        busy = false;
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  const expired = state.offline && now - state.at > KEEP_MS;
  return { boards: expired ? null : state.boards, offline: state.offline, now };
}

const TIMETABLE_TIMEOUT_MS = 2 * TIMEOUT_MS; // about 2.2 MB
const DIRECT_EVERY_MS = 60 * 60_000; // as often as our server reads it
const AENA_TYPES = { departures: 'S', arrivals: 'L' };

const isOffAnswer = (text) => text.startsWith('{"off":true');

// What /api/flight-timetable can say: the list, "off" or "No data".
const isTimetableAnswer = (text) => isOffAnswer(text) || text.startsWith('{"checkedAt":null') || isWholeList(text);

const readOnce = keptReads();

/**
 * Aena's own list as the plan; rejects when it cannot be had. A whole answer from Aena (also a refusal or a page we cannot use) counts
 * for the hour; without one, the failure is given for a minute.
 */
const readDirect = (direction) => readOnce(direction, DIRECT_EVERY_MS, (answered) => {
  const ask = async (url, init) => { const res = await fetch(url, init); answered(!res.ok); return res; };
  return withinTime(TIMETABLE_TIMEOUT_MS, async (signal) => {
    const res = await askAena(ask, AENA_TYPES[direction], Date.now(), '', { signal, headers: { 'User-Agent': DESKTOP_USER_AGENT } });
    const text = await res.text();
    answered(isWholeList(text) || /^\s*[^\s[]/.test(text)); // nothing, or a list cut short, is no whole answer
    const flights = isWholeList(text) && readTimetable(text, direction, Date.now());
    if (!flights) throw new Error('Aena: not a whole list');
    return flights;
  });
});

// Resolves when the app is on screen again.
const shown = () => new Promise((resolve) => {
  const look = () => { if (document.visibilityState === 'hidden') return; document.removeEventListener('visibilitychange', look); resolve(); };
  document.addEventListener('visibilitychange', look);
});

const fetchTimetable = async (direction, isWanted) => {
  const direct = Capacitor.isNativePlatform() && directReadOn();
  // Where there is no Direct Read, any page counts as an answer, as it always has.
  const answer = await askServer(apiUrl(`flight-timetable?direction=${direction}`), { timeoutMs: TIMETABLE_TIMEOUT_MS, isOurs: direct ? isTimetableAnswer : () => true });
  if (answer) {
    if (!answer.ok) throw new Error('flight timetable: refused');
    const flights = readTimetable(answer.text, direction, Date.now());
    if (flights) return { flights };
    if (!isOffAnswer(answer.text)) return { error: 'nodata' };
    setFlightBoardOff(true);
    return { error: 'off' };
  }
  if (!direct) throw new Error('flight timetable: no answer');
  if (isFlightBoardOff()) return { error: 'off' };
  // Our server may have taken its time: Aena is asked only for a list somebody still waits for (ADR-0040 decision 8).
  const hidden = document.visibilityState === 'hidden';
  if (hidden) await shown();
  if (!isWanted()) throw new Error('flight timetable: no longer on screen');
  return hidden ? fetchTimetable(direction, isWanted) : { flights: await readDirect(direction) };
};

/**
 * The timetable of the direction on screen (null: the tab is closed): undefined while loading, else { flights } or { error }.
 * Each direction is asked once while the board is open; after no connection, showing it again asks again.
 */
export function useFlightTimetable(direction) {
  const [lists, setLists] = useState({});
  const asked = useRef(new Set());
  const onScreen = useRef(null);
  useEffect(() => { onScreen.current = direction; return () => { onScreen.current = null; }; }, [direction]);
  useEffect(() => {
    if (!direction || asked.current.has(direction)) return;
    asked.current.add(direction);
    const put = (value) => setLists((l) => ({ ...l, [direction]: value }));
    put(undefined);
    fetchTimetable(direction, () => onScreen.current === direction).then(put, () => { asked.current.delete(direction); put({ error: 'offline' }); });
  }, [direction]);
  return lists[direction];
}
