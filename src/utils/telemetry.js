import { Capacitor } from '@capacitor/core';
import { isAndroid, nativePlatformName } from './platform';
import { APP_RELEASE } from './appRelease';
import { isIosDevice } from './appDownload';
import { isChunkLoadError, isOpaqueScriptError } from './chunkReload';
import { reportsOn } from './reportsSwitch';
import { PUBLIC_KINDS, PRIVATE_PLACE, round3, siteOf } from './publicPlace';

const getAppMode = () => {
  try {
    return typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('mode') === 'dashboard'
      ? 'dashboard'
      : 'map';
  } catch {
    return 'map';
  }
};

export const BOT_UA_REGEX = /(bot|spider|crawl|slurp|mediapartners|googlebot|bingbot|yandex|duckduckbot|baiduspider|sogou|exabot|facebot|ia_archiver|semrush|ahrefs|mj12bot|dotbot|petalbot|headlesschrome|phantomjs|selenium|puppeteer|playwright|cypress|python|curl|wget)/i;

/**
 * Checks if the current browser environment exhibits normal human user behavior
 * rather than an automated bot or crawler.
 */
export function isNormalUserEnvironment() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  // Automated / headless browser flags
  if (navigator.webdriver) return false;

  // Realistic screen dimensions
  if (!window.screen || window.screen.width <= 0 || window.screen.height <= 0) return false;

  // User-Agent bot check
  const ua = navigator.userAgent || '';
  if (BOT_UA_REGEX.test(ua)) return false;

  // Must have at least one browser language configured
  if (!navigator.language && (!navigator.languages || navigator.languages.length === 0)) return false;

  return true;
}

/**
 * Checks if the current client is the app author / developer based on
 * explicit flags or author hardware/browser fingerprint.
 */
export function isDeveloperClient() {
  if (typeof window === 'undefined') return false;

  try {
    // 1. Explicit dev param in URL (?dev=1, ?author=1, #dev)
    const params = new URLSearchParams(window.location.search);
    if (params.get('dev') === '1' || params.get('author') === '1' || window.location.hash === '#dev') {
      window.localStorage?.setItem('xarxa_dev_mode', '1');
      return true;
    }

    // 2. Persisted flag in localStorage
    if (window.localStorage?.getItem('xarxa_dev_mode') === '1') {
      return true;
    }

    // 3. Localhost development. Capacitor serves the installed apps from localhost too, and those are real users.
    if (!Capacitor.isNativePlatform() && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      return true;
    }

    // 4. Author's device fingerprint match:
    // iPhone 440x956 (dpr: 3), Timezone: Europe/Madrid, Language: en-GB
    const isScreenMatch = window.screen?.width === 440 && window.screen?.height === 956;
    const isTzMatch = Intl?.DateTimeFormat?.().resolvedOptions?.().timeZone === 'Europe/Madrid';
    const isLangMatch = (navigator.language === 'en-GB') ||
      (Array.isArray(navigator.languages) && navigator.languages.includes('en-GB'));

    if (isScreenMatch && isTzMatch && isLangMatch) {
      window.localStorage?.setItem('xarxa_dev_mode', '1');
      return true;
    }
  } catch {
    // Ignore storage issues in sandboxed frames
  }

  return false;
}

const getPlatform = () => {
  if (Capacitor.isNativePlatform()) return nativePlatformName();
  if (isIosDevice(navigator.userAgent, navigator.maxTouchPoints)) return 'iOS Safari (Web)';
  return isAndroid() ? 'Android Chrome (Web)' : 'Web Desktop';
};

// The Session id (ADR-0029) lives only in this variable: not in storage, a cookie or a URL, so closing the page ends it.
const SESSION_IDLE_MS = 30 * 60 * 1000;
let session = { id: null, lastEventAt: 0 };

// crypto.randomUUID does not exist on plain http, getRandomValues does.
const newSessionId = () => {
  if (!globalThis.crypto?.getRandomValues) return null; // no Session id is better than a guessable one
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

/** The current Session id; each call counts as an event, so the id is renewed after 30 minutes without one. */
export function getSessionId(now = Date.now()) {
  if (!session.id || now - session.lastEventAt > SESSION_IDLE_MS) session = { id: newSessionId(), lastEventAt: now };
  session.lastEventAt = now;
  return session.id;
}

const peekSessionId = (now = Date.now()) => (session.id && now - session.lastEventAt <= SESSION_IDLE_MS ? session.id : null);

// What was already sent in this Session, kept beside the Session id so that it ends with it. sessionStorage would not:
// it lives for days in the native app's webview, and a later Session would then send nothing (ADR-0029).
let sent = { id: null, keys: new Set() };
/** True the first time a key is seen in the current Session. Asking does not count as an event, so it cannot renew a lapsed Session. */
const claim = (key) => {
  const live = peekSessionId();
  if (!live || sent.id !== live) sent = { id: null, keys: new Set() };
  if (sent.keys.has(key)) return false;
  sent.keys.add(key);
  sent.id = getSessionId(); // the first event after a lapse starts the next Session
  return true;
};
// A send that fails is not marked as sent, so the next attempt tries again.
const sendOnce = async (key, payload) => {
  if (!claim(key)) return;
  try {
    await postTelemetry(payload);
  } catch (err) {
    sent.keys.delete(key);
    throw err;
  }
};

// The one place where the person's switch is enforced. It throws so that callers neither mark the event as sent nor
// remember the incident; every caller already swallows errors.
const postTelemetry = (payload) => {
  if (!reportsOn()) throw new Error('reports are off');
  return fetch(Capacitor.isNativePlatform() ? 'https://xarxa.net/api/telemetry' : '/api/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      language: typeof navigator !== 'undefined' ? navigator.language : undefined,
      appVersion: typeof __GIT_SHA__ !== 'undefined' && __GIT_SHA__ ? `${APP_RELEASE} (${__GIT_SHA__})` : APP_RELEASE,
      ...payload,
      // The owner's own device stays out of the Usage Log; Telegram is filtered separately by the server.
      ...(isDeveloperClient() && { noLog: true }),
      session: getSessionId(),
    }),
  });
};

/**
 * Reports a verified normal user visit to Telegram via /api/telemetry once per session.
 */
export async function reportNormalUserVisit(options = {}) {
  if (typeof window === 'undefined') return;

  try {
    // Exclude developer / author from visitor alerts
    if (isDeveloperClient()) {
      return;
    }

    if (!isNormalUserEnvironment()) {
      return;
    }

    const payload = {
      type: 'user_visit',
      platform: getPlatform(),
      station: options.station || null,
      screen: `${window.screen.width}x${window.screen.height} (dpr: ${window.devicePixelRatio || 1})`,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      language: navigator.language || 'unknown',
      languages: (navigator.languages || []).join(', '),
      timezone: Intl?.DateTimeFormat?.().resolvedOptions?.().timeZone || 'unknown',
      referrer: siteOf(document.referrer) ?? 'Direct',
      path: window.location.pathname, // never the query string; the mode goes in its own field
      mode: getAppMode(),
      userAgent: navigator.userAgent,
    };

    await sendOnce('visit', payload);
  } catch {
    // Non-fatal telemetry failure
  }
}

/**
 * Reports when a user accesses or focuses on a specific station.
 * Deduplicates per station per session to avoid notification spam while browsing.
 */
export async function reportStationAccess(stationName, extra = {}) {
  if (!stationName || typeof window === 'undefined') return;

  try {
    // Exclude developer / author from station access alerts
    if (isDeveloperClient()) {
      return;
    }

    if (!isNormalUserEnvironment()) {
      return;
    }

    const payload = {
      type: 'station_access',
      station: stationName,
      lines: extra.lines || null,
      zone: extra.zone || null,
      platform: getPlatform(),
      path: window.location.pathname, // never the query string; the mode goes in its own field
      mode: getAppMode(),
      userAgent: navigator.userAgent,
    };

    await sendOnce(`station:${stationName}`, payload);
  } catch {
    // Non-fatal
  }
}

/**
 * Reports a pin the user dropped by tapping the map, rounded to about 100 m.
 */
export async function reportMapPin(coordinates) {
  if (typeof window === 'undefined') return;

  try {
    if (isDeveloperClient() || !isNormalUserEnvironment()) return;
    await postTelemetry({
      type: 'map_pin',
      coordinates: roundTo100m(coordinates),
      platform: getPlatform(),
      userAgent: navigator.userAgent,
    });
  } catch {
    // Non-fatal
  }
}

const roundTo100m = (c) => c.map(round3);

/**
 * Reports a navigation route the user opened or started, once per session per stage, route and destination.
 * Both ends are rounded to about 100 m. Legs carry stop names only, never coordinates, and a place
 * that is not a public stop or station is not named.
 */
export async function reportRoute({ journey, origin, destination, stage }) {
  if (typeof window === 'undefined') return;

  try {
    if (isDeveloperClient() || !isNormalUserEnvironment()) return;
    const key = `route:${stage}_${journey.id}_${destination.coordinates.join(',')}`;

    // Only a public stop or station is named; a pin, an address or the user's place could be a home or a workplace.
    const label = (p) => (PUBLIC_KINDS.has(p?.kind) ? p.name : PRIVATE_PLACE);
    const place = (p) => ({ name: label(p), kind: p.kind, coordinates: roundTo100m(p.coordinates) });

    await sendOnce(key, {
      type: 'route',
      stage,
      origin: place(origin),
      destination: place(destination),
      totalMin: journey.totalMin,
      transfers: journey.transfers,
      walkMetres: journey.walkMetres,
      legs: journey.legs.map((l) => (l.type === 'walk'
        ? { type: l.type, metres: l.metres, from: label(l.from), to: label(l.to) }
        : { type: l.type, mode: l.mode, lines: l.lines, from: label(l.from), to: label(l.to) })),
      platform: getPlatform(),
      userAgent: navigator.userAgent,
    });
  } catch {
    // Non-fatal
  }
}

/** A stop's name for the Usage Log; a MetroBus-only stop says so, because the two networks name stops alike. */
export const usageStopName = (stop) => {
  const name = stop?.name || stop?.stopName || null;
  return name && stop.network === 'metrobus' ? `MetroBus · ${name}` : name;
};
/** A bus line's public label, with its network ("EMT 1", "MetroBus 161A"). */
export const usageLineName = (line) => (line?.id ? `${line.network === 'metrobus' ? 'MetroBus' : 'EMT'} ${line.id}` : null);

/**
 * Reports what a person did or missed, for the Usage Log only (ADR-0029): the server never turns these into Telegram messages.
 *   reportUsage('feature_open', { feature, name })  once per feature and name per Session; name is a stop, line or station, else null
 *   reportUsage('unmet_need', { need, reason })     neither field holds what the person typed; the caller sends it once per search and guards itself
 * A feature_open comes from the person's tap, never from an effect that also runs on a restore, a refresh or a re-render.
 */
export async function reportUsage(type, fields) {
  if (typeof window === 'undefined') return;
  try {
    if (isDeveloperClient() || !isNormalUserEnvironment()) return;
    const common = { platform: getPlatform(), userAgent: navigator.userAgent };
    if (type === 'feature_open') {
      const payload = { type, feature: fields.feature, name: fields.name ?? null, ...common };
      await sendOnce(`feature_open:${payload.feature}:${payload.name ?? ''}`, payload);
    } else {
      await postTelemetry({ type, need: fields.need, reason: fields.reason ?? null, ...common });
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Reports major application incidents and crashes to Telegram.
 */
export async function reportIncident(incidentData) {
  if (typeof window === 'undefined') return;
  // A stale build asking for a chunk that a deploy removed: a reload fixes it, nothing to alert on.
  if (isChunkLoadError(incidentData.error)) return;
  // Wallet browsers (Brave, MetaMask) inject a script that touches window.ethereum; it is not our code.
  if (/window\.(ethereum|solana)\b/.test(String(incidentData.error))) return;

  try {
    const errorKey = `xarxa_incident_${incidentData.error || ''}`.slice(0, 100);
    // Deduplicate same error during same session to avoid alert loops
    if (window.sessionStorage?.getItem(errorKey)) {
      return;
    }

    await postTelemetry({
      type: 'incident',
      ...incidentData,
      platform: getPlatform(),
      userAgent: navigator.userAgent,
      url: window.location.origin + window.location.pathname, // no query string or hash
      mode: getAppMode(),
      timestamp: new Date().toISOString(),
    });

    window.sessionStorage?.setItem(errorKey, '1');
  } catch {
    // Non-fatal
  }
}

/**
 * Reports that a live-data API (EMT bus, FGV train) is refusing or failing, or has recovered, to Telegram.
 * Goes out even from the owner's own device: that is where the request rate is being tested. Only the
 * API, the failure class, counts and the platform are sent, never a station, stop or location.
 */
export async function reportApiTrouble(alert) {
  if (typeof window === 'undefined') return;
  try {
    const platform = Capacitor.isNativePlatform() ? nativePlatformName() : 'Web';
    await postTelemetry({
      type: 'api_trouble',
      ...alert,
      platform,
      userAgent: navigator.userAgent,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-fatal: the watcher must never break the app
  }
}

/**
 * Initializes global uncaught error listeners for incident reporting.
 */
export function setupIncidentReporting() {
  if (typeof window === 'undefined') return;

  window.addEventListener('error', (event) => {
    if (!event.error && !event.message) return;
    const msg = event.message || event.error?.message || 'Unknown error';
    if (msg.includes('ResizeObserver') || msg.includes('chrome-extension://')) return;
    // The browser hides the detail of cross-origin script failures; there is nothing to act on.
    if (isOpaqueScriptError(msg, event.filename)) return;

    reportIncident({
      error: msg,
      stack: (event.error?.stack || '').slice(0, 1000),
      source: `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = typeof reason === 'string' ? reason : reason?.message || 'Unhandled Promise Rejection';
    if (msg.includes('ResizeObserver') || msg.includes('chrome-extension://')) return;

    reportIncident({
      error: msg,
      stack: (reason?.stack || '').slice(0, 1000),
      source: 'Promise Rejection',
    });
  });
}
