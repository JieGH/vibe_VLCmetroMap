// Asks /api/flights for the Flight Board (#303, ADR-0027) while the board is open: at once, every 30 s while the screen is visible and on
// coming back to it; never in the background and never two requests at once. Native apps call xarxa.net.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { setFlightBoardOff } from './flightBoardOff';
import { readTimetable } from '../utils/flightTimetable';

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

const fetchTimetable = async (direction) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2 * TIMEOUT_MS); // about 2.2 MB
  try {
    const res = await fetch(apiUrl(`flight-timetable?direction=${direction}`), { signal: ctl.signal });
    if (!res.ok) throw new Error(`flight timetable ${res.status}`);
    const text = await res.text();
    const flights = readTimetable(text, direction, Date.now());
    return flights ? { flights } : { error: text.startsWith('{"off":true') ? 'off' : 'nodata' };
  } finally { clearTimeout(timer); }
};

/**
 * The timetable of the direction on screen (null: the tab is closed): undefined while loading, else { flights } or { error }.
 * Each direction is asked once while the board is open; after no connection, showing it again asks again.
 */
export function useFlightTimetable(direction) {
  const [lists, setLists] = useState({});
  const asked = useRef(new Set());
  useEffect(() => {
    if (!direction || asked.current.has(direction)) return;
    asked.current.add(direction);
    const put = (value) => setLists((l) => ({ ...l, [direction]: value }));
    put(undefined);
    fetchTimetable(direction).then(put, () => { asked.current.delete(direction); put({ error: 'offline' }); });
  }, [direction]);
  return lists[direction];
}
