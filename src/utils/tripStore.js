// A trip in progress survives a restart (#437). The phone keeps what cannot be worked out again, in localStorage, and
// nothing is sent anywhere: the sheet the trip was started from, its Destination, the planned Journey and the departure
// the person chose. Everything else (live times, where the person is, which step) is fetched or derived again.
// It is written once, when the trip starts (nothing in it changes during a trip: a trip never re-plans), and removed
// when the trip ends, so there is no write per GPS fix.
import { Capacitor } from '@capacitor/core';

export const TRIP_KEY = 'xarxa_trip';
const SHAPE = 1; // bump when the record changes: an older one is dropped, never migrated
// A delayed or missed connection (a bus every 60 min) must not drop the trip; two hours past the planned arrival the
// person has surely stopped using it, and an old trip on the screen is worse than none.
export const TRIP_MARGIN_MS = 2 * 60 * 60000;

const store = () => { try { return window.localStorage; } catch { return null; } };

// The website: one trip per tab, so two tabs never end or restore each other's trip. The app has one window.
const tabId = () => {
  if (Capacitor.isNativePlatform()) return 'app';
  try {
    const id = window.sessionStorage.getItem('xarxa_tab') ?? crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
    window.sessionStorage.setItem('xarxa_tab', id);
    return id;
  } catch { return 'tab'; }
};

const remove = () => { try { store()?.removeItem(TRIP_KEY); } catch { /* nothing to remove */ } };
const read = () => { try { return JSON.parse(store()?.getItem(TRIP_KEY) ?? 'null'); } catch { return undefined; } };
const wellFormed = (r) => r?.v === SHAPE && typeof r.tab === 'string' && r.sheet?.kind && r.sheet.object && Array.isArray(r.destination?.coordinates) && typeof r.journeyId === 'string'
  && typeof r.plannedAtWallMs === 'number' && Array.isArray(r.plan?.journeys) && r.plan.journeys.some((j) => j?.id === r.journeyId && Array.isArray(j.legs));

let restored = false; // this page started from a stored trip
let pending; // undefined: not read yet; null: nothing to restore (or already taken)

export function saveTrip(record) {
  pending = null;
  try { store()?.setItem(TRIP_KEY, JSON.stringify({ v: SHAPE, tab: tabId(), ...record })); } catch { /* full or private mode: the trip just does not survive */ }
}

export function clearTrip() {
  pending = null;
  const stored = read();
  if (!stored || stored.tab === tabId()) remove();
}

/** The trip to restore at start-up, read once (App's first render reads it, the sheet and JourneyUI get the same answer): null when there is none, it is another tab's, too old, or broken (then removed). */
export function pendingTrip(now = Date.now()) {
  if (pending !== undefined) return pending;
  pending = null;
  const record = read();
  if (record === null) return null;
  const journey = wellFormed(record) && record.plan.journeys.find((j) => j?.id === record.journeyId);
  if (journey) {
    const arriveMs = record.plannedAtWallMs + (journey.arriveMin - record.plan.plannedAtMin) * 60000;
    if (now <= arriveMs + TRIP_MARGIN_MS) {
      if (record.tab !== tabId()) return null; // another tab's trip stays where it is, until it is too old: a closed tab cannot remove it
      restored = true;
      return (pending = record);
    }
  }
  remove();
  return null;
}

/** After a crash: a trip this page started from may be the cause (a record an update no longer understands), so the reload starts without it. */
export function dropRestoredTrip() {
  if (restored) remove();
}

/** For tests: forget what was read, as a restart of the app does. */
export const resetTripStore = () => { pending = undefined; restored = false; };
