// Asks our /api/service-status when the app opens, when it comes back to the screen and every 5 minutes while visible; never in the
// background, and nothing waits for it (#293, ADR-0026). Returns the last good `networks` object, or null before the first answer.
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { setFlightBoardOff } from './flightBoardOff';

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

export function useServiceStatus() {
  const [networks, setNetworks] = useState(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let alive = true;
    let busy = false;
    const load = async () => {
      if (document.visibilityState === 'hidden' || busy) return;
      busy = true;
      try {
        const next = await fetchServiceStatus();
        if (alive) setNetworks(next);
      } catch {
        // keep the last answer; the new `now` lets the 60-minute rule look at it again
      } finally {
        if (alive) setNow(Date.now());
        busy = false;
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load); // not also `focus`: coming back fires both, and each alt-tab would ask twice
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return { networks, now };
}
