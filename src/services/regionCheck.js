// Which country the visitor's connection comes from, asked of our own /api/region only when it can have changed. The FGV
// and EMT services can refuse addresses outside Spain, so a visitor on a VPN or abroad gets a heads-up before
// they wonder why the trains and buses are missing. Only the country code travels; no IP is stored.
import { useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { RESUME_AFTER_HIDDEN_MS } from './autoLocate';

export { RESUME_AFTER_HIDDEN_MS };

// Cloudflare reports XX for an unknown country; anything else that is not ES (T1 is Tor) is outside Spain.
export function isOutsideSpain(country) {
  return typeof country === 'string' && /^[A-Z]{2}$|^T1$/i.test(country) && !/^(ES|XX)$/i.test(country);
}

let country = null;
let started = false;
const listeners = new Set();

export async function fetchCountry(fetchFn = fetch) {
  const url = Capacitor.isNativePlatform() ? 'https://xarxa.net/api/region' : '/api/region';
  try {
    const res = await fetchFn(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body?.country === 'string' ? body.country : null;
  } catch {
    return null;
  }
}

// `npm run dev` has no /api/region, so ?region=US stands in for it there. Never read in a production build.
function devOverride() {
  if (!import.meta.env.DEV) return null;
  return new URLSearchParams(window.location.search).get('region');
}

// Outside Spain a VPN switched off sends no event, and a first check that failed may get none either, so ask again at the pace
// of a return after a pause. In Spain nothing is asked until something says the connection may have changed (#431).
let slowTimer = null;
function scheduleSlowRecheck() {
  clearTimeout(slowTimer);
  if (country !== null && !isOutsideSpain(country)) return;
  slowTimer = setTimeout(() => (document.visibilityState === 'hidden' ? scheduleSlowRecheck() : refreshCountry()), RESUME_AFTER_HIDDEN_MS);
}

/** Ask now. Also for a live service that stops answering: a VPN switched on during a visit sends no event. */
export async function refreshCountry() {
  const override = devOverride();
  const c = await (override ? Promise.resolve(override) : fetchCountry());
  // A failed lookup says nothing about the connection, so keep the last answer instead of clearing the notice.
  if (c !== null || country === null) {
    if (c !== country) {
      country = c;
      listeners.forEach((fn) => fn());
    }
  }
  scheduleSlowRecheck();
}

export function startRegionCheck() {
  if (started || typeof window === 'undefined') return;
  started = true;
  refreshCountry();
  // A VPN is most likely toggled while the app is away or the network changes, so only those moments ask again.
  let hiddenAt = null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (away >= RESUME_AFTER_HIDDEN_MS) refreshCountry();
  });
  window.addEventListener('online', refreshCountry);
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Snapshot for components that re-render with a parent that already subscribes (useOutsideSpain). */
export const getOutsideSpain = () => isOutsideSpain(country);

/** True once the lookup has answered and the connection is outside Spain; false while unknown. */
export function useOutsideSpain() {
  return useSyncExternalStore(subscribe, getOutsideSpain, () => false);
}
