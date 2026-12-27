// User Location
//
// The one module that talks to the device's location. Everything the locate
// button needs comes back from a single `locate()` call: the fix, how much to
// trust it, the Nearest Station if there is one worth naming, and a sentence
// explaining any of the ways this ends without one.
//
// The provider is an argument rather than an import so the failure paths — a
// denial, services switched off, a fix that never arrives — are testable
// without a browser or a phone. See ADR-0004 for why the provider is the
// Capacitor plugin on both targets and never `navigator.geolocation`.
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import metroData from '../data/metro_lines.json';
import gtfsData from '../data/gtfs_expanded.json';
import { getDistance } from '../utils/geoUtils';
import { isInNetworkRegion } from '../utils/mapRegion';

// Beyond this, there is no Nearest Station worth naming — only a far one. Set
// at walking distance rather than anything the network implies: the question
// the button answers is "which platform do I walk to", and 2 km is already
// twenty-five minutes of walking.
export const NEAREST_STATION_RANGE_M = 2000;

// A fix rougher than this cannot choose between neighbouring Stations, so it is
// not allowed to try. Nearest-neighbour spacing on this network is 632 m at the
// median and 387 m at the first quartile, which puts half the gap between
// neighbours under 200 m in the dense parts of the city. A ±500 m fix standing
// between two Stations picks by coin flip; naming the winner would present that
// flip as an answer. The map still centres on the fix — being located is useful
// even when it cannot pick a platform for you.
export const MAX_USABLE_ACCURACY_M = 500;

// How long before a fix is declared lost. The plugin takes a timeout of its own
// and honours it on both targets, but a hung bridge call would never reject at
// all, and a button spinning forever is worse than one that says it failed.
export const FIX_TIMEOUT_MS = 10000;

// A fix this fresh is reused rather than re-acquired, so pressing the button
// twice in quick succession is instant instead of waiting on the GPS again.
export const FIX_MAX_AGE_MS = 30000;

// Extra time when the first fix may be sitting behind the browser's permission prompt. On the web nothing asks up
// front, so the prompt comes from getCurrentPosition itself and the time a person takes to read it and tap Allow
// would otherwise be spent out of the same stopwatch (iOS Safari: tap Allow after 6 s and the fix times out).
export const PROMPT_GRACE_MS = 20000;

// Mirrors the station set MapView draws (MapView.jsx). gtfs_expanded.json
// carries every Station on the network, so it is the single source here;
// metro_lines.json only contributes points it alone knows about.
const gtfsStations = (gtfsData && gtfsData.features)
  ? gtfsData.features.filter((f) => f.geometry.type === 'Point')
  : [];
const gtfsStationNames = new Set(gtfsStations.map((f) => f.properties.name));
export const STATIONS = [
  ...gtfsStations,
  ...metroData.features.filter(
    (f) => f.geometry.type === 'Point' && !gtfsStationNames.has(f.properties.name)
  ),
];

/**
 * The Station lying the smallest straight-line distance from a coordinate.
 * Straight-line rather than along the network, because you walk to a Station
 * rather than ride to it.
 *
 * Deliberately policy-free: it names the nearest Station however far away that
 * is, and leaves `locate()` to decide whether the answer is worth showing. That
 * split is what lets the caller say how far off the network you actually are.
 *
 * @param {[number, number]} coordinates [lon, lat]
 * @returns {{station: object, distance: number} | null}
 */
export const findNearestStation = (coordinates) => {
  let best = null;

  for (const station of STATIONS) {
    const distance = getDistance(coordinates, station.geometry.coordinates);
    if (!best || distance < best.distance) best = { station, distance };
  }

  return best;
};

// Android 12+ lets the viewer pick Approximate: only `coarseLocation` is then 'granted' and `location` (fine and
// coarse together) is not. iOS and the web report the same state under both names, so they never differ there.
const hasAccess = (p) => Boolean(p) && (p.location === 'granted' || p.coarseLocation === 'granted');
const isCoarseOnly = (p) => hasAccess(p) && p.location !== 'granted';

// On Android, a call with enableHighAccuracy: true asks for the exact permission again when only the coarse one is
// held (plugin getAlias). The permission is read on every call, so a Precise grant made later in Settings counts.
const fixOptions = async (options) => {
  if (!options?.enableHighAccuracy) return options;
  try {
    if (isCoarseOnly(await Geolocation.checkPermissions())) return { ...options, enableHighAccuracy: false };
  } catch {
    // Services off or no Permissions API: keep the options and let the call report it.
  }
  return options;
};

export const defaultProvider = {
  checkPermissions: () => Geolocation.checkPermissions(),
  requestPermissions: () => Geolocation.requestPermissions(),
  getCurrentPosition: async (options) => Geolocation.getCurrentPosition(await fixOptions(options)),
  watchPosition: async (options, callback) => Geolocation.watchPosition(await fixOptions(options), callback),
  clearWatch: (id) => Geolocation.clearWatch({ id }),
};

const MESSAGES = {
  declined: 'Location was not turned on. Tap the locate button when you want to find your nearest station.',
  denied: 'Location is off for this app. Turn it on in Settings to find your nearest station.',
  servicesOff: 'Location is off on this phone. Turn on Location in your phone\'s settings, then try again.',
  unavailable: 'Location services are unavailable on this device right now.',
  timeout: 'Could not get a location fix. Try again somewhere with a clearer view of the sky.',
  imprecise: 'Your location is too rough to pick a station from.',
  'out-of-range': 'You are not near any metro station on this network.',
  outsideRegion: 'You are outside the area Xarxa covers: Valencia and around.',
  insecure: 'Location only works on a secure page. Open the https:// address of this site.',
};

// Browsers (Safari on iPhone included) refuse geolocation outright on a page that is not a secure context, such as
// http://192.168.x.x on a LAN. The native apps are exempt: the plugin asks the OS, not the page.
const defaultIsSecure = () => (
  Capacitor.isNativePlatform() || typeof window === 'undefined' || window.isSecureContext !== false
);

const failure = (status) => ({
  status,
  coordinates: null,
  accuracy: null,
  fetchedAt: null,
  nearestStation: null,
  distance: null,
  reason: null,
  message: MESSAGES[status],
});

// Browser codes are exact; native errors arrive through the bridge as plain
// messages, so the text is the only thing left to read. Anything unrecognised
// is 'unavailable' rather than 'denied', because wrongly telling someone to
// change a permission they never refused sends them to the wrong screen.
export const classifyError = (error) => {
  if (!error) return 'unavailable';

  if (error.code === 1) return 'denied';
  if (error.code === 2) return 'unavailable';
  if (error.code === 3) return 'timeout';

  const text = String(error.message || '').toLowerCase();
  // The plugin's "Location services are not enabled." and, on Android, the person turning down the system's
  // "turn on location" dialog ("Request to enable location was denied."): neither is a refusal of this app.
  if (text.includes('not enabled') || text.includes('enable location')) return 'servicesOff';
  if (text.includes('denied') || text.includes('permission')) return 'denied';
  if (text.includes('timeout') || text.includes('timed out')) return 'timeout';
  return 'unavailable';
};

// Capacitor's way of saying "this platform has no implementation of that
// method", as opposed to "I asked and the answer was no". The web build throws
// it from both permission calls: it has no requestPermissions at all, and
// checkPermissions needs a Permissions API not every browser has. Neither says
// anything about whether a fix is obtainable — in a browser it is
// getCurrentPosition itself that raises the prompt — so both mean carry on.
const isMethodMissing = (error) =>
  Boolean(error) && (error.code === 'UNIMPLEMENTED' || error.code === 'UNAVAILABLE');

const TIMED_OUT = Symbol('timed out');

const withTimeout = (promise, ms) => {
  let timer;
  const stopwatch = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, stopwatch]).finally(() => clearTimeout(timer));
};

// Threshold below which a fast fix is considered accurate enough to short-circuit
// without waiting 3–6s for a high-accuracy satellite fix.
export const FAST_FIX_MAX_ACCURACY_M = 15;

// Timeout for the fast low-accuracy / cached Stage 1 fix before falling back to high-accuracy fix.
export const FAST_FIX_TIMEOUT_MS = 2500;

// Freshness window for the Stage 2 high-accuracy fix, ensuring the device queries
// hardware satellites rather than returning Stage 1's low-accuracy cache.
export const REFINED_FIX_MAX_AGE_MS = 5000;

// Set the first time the system prompt is raised on the viewer's behalf at
// launch, and never cleared. Android offers the prompt again after a single
// deny, so asking the OS "may I ask?" cannot tell a first launch from the tenth.
export const AUTO_LOCATE_PROMPTED_KEY = 'xarxa.autoLocatePrompted';

/**
 * Whether launch-time location may run, and whether it may ask first.
 *
 * Granted: locate silently, every launch. Denied: never. Otherwise the first launch asks once, native and web
 * alike, recording `xarxa.autoLocatePrompted` so a viewer who ignores the prompt is not nagged on every visit;
 * the locate button stays the way back in. Native asks only when the OS says it will show a prompt. The web also
 * asks when the permission cannot be read (a browser without the Permissions API, older Safari), because
 * getCurrentPosition is what raises the browser's own prompt and a refusal there is quiet. Opening the map
 * and finding the viewer is the point of the app, so the web does ask on load (it did not before: ADR-0008, changed
 * by ADR-0010).
 *
 * `permission` is the plugin's word for it ('granted', 'denied', 'prompt',
 * 'prompt-with-rationale') or anything else when it could not be read.
 *
 * @param {{isNative: boolean, permission: string, askedBefore: boolean}} state
 * @returns {'locate' | 'prompt-then-locate' | 'skip'}
 */
export const autoLocatePolicy = ({ isNative, permission, askedBefore }) => {
  if (permission === 'granted') return 'locate';
  if (permission === 'denied' || askedBefore) return 'skip';
  const promptable = permission === 'prompt' || permission === 'prompt-with-rationale';
  return promptable || !isNative ? 'prompt-then-locate' : 'skip';
};

const defaultStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

// Unreadable storage counts as already asked: if the flag cannot be kept, the
// prompt would come back on every launch, which is the nagging it exists to stop.
const wasPrompted = (storage) => {
  try {
    return storage.getItem(AUTO_LOCATE_PROMPTED_KEY) === '1';
  } catch {
    return true;
  }
};

const markPrompted = (storage) => {
  try {
    storage.setItem(AUTO_LOCATE_PROMPTED_KEY, '1');
  } catch {
    // Nothing to do: wasPrompted reads the same failure as "asked".
  }
};

/**
 * Decide, from the live permission and the stored flag, whether to locate at
 * launch. Marks the flag before the prompt is raised, so an app killed with the
 * prompt on screen still counts as asked.
 *
 * @param {object} [options]
 * @param {object} [options.provider]
 * @param {boolean} [options.isNative]
 * @param {Storage|null} [options.storage]
 * @returns {Promise<'locate' | 'skip'>}
 */
export const resolveAutoLocate = async ({
  provider = defaultProvider,
  isNative = Capacitor.isNativePlatform(),
  storage = defaultStorage(),
} = {}) => {
  let permission = 'unknown';
  try {
    const state = await provider.checkPermissions();
    permission = hasAccess(state) ? 'granted' : state.location;
  } catch {
    // Services off, or a browser with no Permissions API: neither is a grant.
  }

  const askedBefore = storage ? wasPrompted(storage) : true;
  const verdict = autoLocatePolicy({ isNative, permission, askedBefore });
  if (verdict === 'prompt-then-locate') markPrompted(storage);
  return verdict === 'skip' ? 'skip' : 'locate';
};

let cachedPermission = null;

/**
 * Resets the in-memory permission cache. Exported for tests.
 */
export const resetPermissionCache = () => {
  cachedPermission = null;
};

const queryRawReading = async (provider, options, timeout) => {
  try {
    const reading = await withTimeout(provider.getCurrentPosition(options), timeout);
    return { reading, error: null };
  } catch (err) {
    return { reading: null, error: classifyError(err) };
  }
};

const buildLocatedResult = (reading, now) => {
  if (!reading || !reading.coords) return null;

  const coordinates = [reading.coords.longitude, reading.coords.latitude];
  // Outside the map's region no station, board or circle can answer: the fix is not passed on at all (#429).
  if (!isInNetworkRegion(coordinates)) return failure('outsideRegion');
  const accuracy = Number.isFinite(reading.coords.accuracy)
    ? reading.coords.accuracy
    : null;

  const located = {
    status: 'located',
    coordinates,
    accuracy,
    fetchedAt: now,
    nearestStation: null,
    distance: null,
    reason: null,
    message: '',
  };

  if (accuracy !== null && accuracy > MAX_USABLE_ACCURACY_M) {
    return { ...located, reason: 'imprecise', message: MESSAGES.imprecise };
  }

  const nearest = findNearestStation(coordinates);
  if (!nearest || nearest.distance > NEAREST_STATION_RANGE_M) {
    return { ...located, reason: 'out-of-range', message: MESSAGES['out-of-range'] };
  }

  return {
    ...located,
    nearestStation: nearest.station,
    distance: nearest.distance,
    message: `${nearest.station.properties.name} · ${Math.round(nearest.distance)} m away`,
  };
};

/**
 * Take one fix of the User Location and say what it is good for.
 *
 * Five statuses, because they are five different things to do about it:
 * 'located' (with or without a Nearest Station), 'denied' (change this app's setting),
 * 'servicesOff' (turn Location on in the phone), 'unavailable' (nothing you can do here), 'timeout' (try again). A 'located'
 * result with no Nearest Station carries a `reason` — 'imprecise' when the fix
 * is too rough to choose, 'out-of-range' when there is genuinely nothing near —
 * because the map does the same thing in both cases and only the sentence
 * differs.
 *
 * @param {object} [options]
 * @param {object} [options.provider]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.now]
 * @param {Function} [options.onProgressiveFix] Optional callback invoked with the fast Stage 1 fix
 * @param {() => Promise<boolean>} [options.beforePrompt] Awaited just before the system permission prompt is raised (Android's rationale dialog). Resolving false ends the call as 'declined' without prompting.
 * @returns {Promise<object>}
 */
export const locate = async ({
  provider = defaultProvider,
  timeoutMs = FIX_TIMEOUT_MS,
  now = Date.now(),
  onProgressiveFix = null,
  beforePrompt = null,
  promptGraceMs = PROMPT_GRACE_MS,
  isSecureContext = defaultIsSecure(),
} = {}) => {
  const startTime = Date.now();

  if (!isSecureContext) return failure('insecure');

  let coarseOnly = false;
  if (cachedPermission !== 'granted') {
    let permission = null;
    try {
      // The plugin throws from here when system location services are switched
      // off, which is a different fix from "allow this app" and gets its own
      // sentence.
      permission = await provider.checkPermissions();
    } catch (error) {
      if (!isMethodMissing(error)) return failure(classifyError(error));
    }

    coarseOnly = isCoarseOnly(permission);
    if (permission && !hasAccess(permission)) {
      // A stored 'denied' is asked again: Android keeps it after the person picks "Ask every time" in Settings,
      // and only the system knows whether it will show the prompt (it answers at once when it will not). The
      // explanation was shown before the first refusal, so it is not repeated.
      if (permission.location !== 'denied' && typeof beforePrompt === 'function') {
        let proceed = false;
        try {
          proceed = Boolean(await beforePrompt());
        } catch {
          proceed = false;
        }
        if (!proceed) return failure('declined');
      }
      try {
        const requested = await provider.requestPermissions();
        if (!hasAccess(requested)) {
          cachedPermission = 'denied';
          return failure('denied');
        }
        coarseOnly = isCoarseOnly(requested);
      } catch (error) {
        if (!isMethodMissing(error)) return failure(classifyError(error));
        // No way to ask up front, so the prompt — and any refusal of it — arrives
        // from getCurrentPosition below instead.
      }
    }

    // Coarse only is not cached, so the next locate reads the permission again and finds a Precise grant.
    if (permission && permission.location === 'granted') {
      cachedPermission = 'granted';
    }
  }
  const cacheGranted = () => { if (!coarseOnly) cachedPermission = 'granted'; };

  // Permission not known to be granted: the browser's own prompt may still be open when we ask for the fix, and
  // a person reading it is not a slow GPS. Give that case the whole budget plus a grace period, and skip the
  // 2.5 s fast-fix stopwatch, which would expire behind the prompt.
  const promptMayBePending = cachedPermission !== 'granted' && !coarseOnly;
  const budget = promptMayBePending ? timeoutMs + promptGraceMs : timeoutMs;

  // Stage 1: Fast fix (cell / Wi-Fi / cached fix, enableHighAccuracy: false)
  const elapsedStage1 = Date.now() - startTime;
  // Coarse only has no second stage, so its one request gets the whole time, counted from the answered prompt.
  const stage1Timeout = coarseOnly ? timeoutMs : promptMayBePending
    ? Math.max(10, budget - elapsedStage1)
    : Math.min(FAST_FIX_TIMEOUT_MS, Math.max(10, timeoutMs - elapsedStage1));

  const { reading: stage1Reading, error: stage1Error } = await queryRawReading(
    provider,
    {
      enableHighAccuracy: false,
      timeout: stage1Timeout,
      maximumAge: FIX_MAX_AGE_MS,
    },
    stage1Timeout
  );

  if (stage1Error === 'denied') {
    cachedPermission = null;
    return failure('denied');
  }

  let stage1Result = null;
  let roughOutside = null;
  if (stage1Reading && stage1Reading !== TIMED_OUT && stage1Reading.coords) {
    cacheGranted();
    stage1Result = buildLocatedResult(stage1Reading, now);
    if (stage1Result?.status === 'outsideRegion') {
      // A rough fix (cell, Wi-Fi or the address of the connection) can be a whole city wrong: let the exact one decide.
      if (coarseOnly || !(stage1Reading.coords.accuracy > MAX_USABLE_ACCURACY_M)) return stage1Result;
      roughOutside = stage1Result;
      stage1Result = null;
    }
    if (stage1Result) {
      if (typeof onProgressiveFix === 'function') {
        onProgressiveFix(stage1Result);
      }
      // If Stage 1 is already pinpoint accurate (<= 15m), resolve immediately!
      if (stage1Result.accuracy !== null && stage1Result.accuracy <= FAST_FIX_MAX_ACCURACY_M) {
        return stage1Result;
      }
    }
  }

  // Coarse only: a high-accuracy request would ask for the exact permission again, so the first fix is the answer.
  if (coarseOnly) return stage1Result || failure(stage1Error || 'timeout');

  // Stage 2: Refined high-accuracy fix (enableHighAccuracy: true)
  const elapsedStage2 = Date.now() - startTime;
  const remainingTimeout = budget - elapsedStage2;

  if (remainingTimeout <= 0) {
    return stage1Result || roughOutside || failure('timeout');
  }

  const { reading: stage2Reading, error: stage2Error } = await queryRawReading(
    provider,
    {
      enableHighAccuracy: true,
      timeout: remainingTimeout,
      maximumAge: REFINED_FIX_MAX_AGE_MS,
    },
    remainingTimeout
  );

  if (stage2Error === 'denied') {
    cachedPermission = null;
    return failure('denied');
  }

  if (stage2Reading === TIMED_OUT) {
    return stage1Result || roughOutside || failure('timeout');
  }

  if (!stage2Reading || !stage2Reading.coords) {
    return stage1Result || roughOutside || failure(stage2Error || 'unavailable');
  }

  cacheGranted();
  const stage2Result = buildLocatedResult(stage2Reading, now);

  if (stage1Result && stage2Result) {
    if (stage2Result.status === 'outsideRegion') return stage1Result; // at the border: the first answer is already on the map
    // Preserve Stage 1 fix if Stage 2 is imprecise or has worse accuracy
    if (stage2Result.reason === 'imprecise' && stage1Result.reason !== 'imprecise') {
      return stage1Result;
    }
    if (
      Number.isFinite(stage1Result.accuracy) &&
      Number.isFinite(stage2Result.accuracy) &&
      stage2Result.accuracy > stage1Result.accuracy
    ) {
      return stage1Result;
    }
    stage2Result.isRefinement = true;
  }

  return stage2Result || (stage1Result || failure('unavailable'));
};

export default locate;

// A live feed of the viewer's position, for the walking box: the distance to a Station keeps counting down as
// they walk. Only fixes good enough to trust are passed on, and not more often than MIN_WATCH_INTERVAL_MS, so a
// chatty GPS neither drains the battery through re-renders nor makes the figure flicker.
export const MIN_WATCH_INTERVAL_MS = 2000;

/**
 * @param {object} options
 * @param {(fix: {coordinates: [number, number], accuracy: number|null}) => void} options.onFix
 * @param {object} [options.provider]
 * @param {() => number} [options.now]
 * @param {object} [options.watchOptions] Provider watch options (live tracking lowers accuracy when stationary)
 * @param {number} [options.minIntervalMs] Fixes closer together than this are dropped
 * @param {(status: 'denied'|'servicesOff'|'unavailable'|'timeout') => void} [options.onError] Called for provider errors; the watch itself is left running
 * @returns {() => void} stops the watch (safe to call twice, or before the watch has started)
 */
export const watchLocation = ({
  onFix,
  provider = defaultProvider,
  now = Date.now,
  watchOptions = { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 },
  minIntervalMs = MIN_WATCH_INTERVAL_MS,
  onError = null,
}) => {
  if (typeof provider.watchPosition !== 'function') return () => {};
  let stopped = false;
  let id = null;
  let lastAt = -Infinity;

  const clear = () => {
    if (id === null || typeof provider.clearWatch !== 'function') return;
    Promise.resolve(provider.clearWatch(id)).catch(() => {});
    id = null;
  };

  Promise.resolve(provider.watchPosition(
    watchOptions,
    (reading, error) => {
      if (stopped) return;
      if (error) {
        if (onError) onError(classifyError(error));
        return;
      }
      if (!reading || !reading.coords) return;
      const accuracy = Number.isFinite(reading.coords.accuracy) ? reading.coords.accuracy : null;
      if (accuracy !== null && accuracy > MAX_USABLE_ACCURACY_M) return;
      const at = now();
      if (at - lastAt < minIntervalMs) return;
      lastAt = at;
      onFix({ coordinates: [reading.coords.longitude, reading.coords.latitude], accuracy });
    },
  )).then((watchId) => {
    id = watchId;
    if (stopped) clear();
  }).catch((error) => {
    if (!stopped && onError) onError(classifyError(error));
  });

  return () => {
    stopped = true;
    clear();
  };
};
