import { Capacitor } from '@capacitor/core';
import { isPlayBuild } from './platform';
import { APP_RELEASE } from './appRelease';

// Last failed request per API, so a screenshot or bug report shows "blocked
// (403)" rather than "fetch failed" (#123). Class, status and time only: never
// the address, the URL or anything about the user.
const lastApiFailure = { train: null, bus: null, metrobus: null };
// Failures since the last good answer, and when that answer came: the header's service status reads these.
const failuresInARow = { train: 0, bus: 0, metrobus: 0 };
const lastApiSuccessAt = { train: null, bus: null, metrobus: null };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

export function recordApiFailure(api, { kind, status }) {
  lastApiFailure[api] = { kind, status: status ?? null, at: new Date().toISOString() };
  failuresInARow[api] += 1;
  emit();
}

export function recordApiSuccess(api) {
  const hadTrouble = failuresInARow[api] > 0;
  failuresInARow[api] = 0;
  lastApiSuccessAt[api] = new Date().toISOString();
  if (hadTrouble) emit();
}

// Network requests sent per API in the last minute. Only the count is kept, never what was asked for. An API alert
// carries it so a block can be read against the rate that preceded it.
const REQUEST_LOG_WINDOW_MS = 60_000;
const requestLog = { train: [], bus: [], metrobus: [] };

export function recordApiRequest(api, now = Date.now()) {
  const log = requestLog[api];
  if (!log) return;
  log.push(now);
  while (log.length && now - log[0] > REQUEST_LOG_WINDOW_MS) log.shift();
}

/** Requests sent to `api` in the last `windowMs` (at most one minute is remembered). */
export function getRecentRequestCount(api, windowMs = REQUEST_LOG_WINDOW_MS, now = Date.now()) {
  return (requestLog[api] || []).filter((t) => now - t <= windowMs).length;
}

export function subscribeApiStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Per API: the last failure, how many failures in a row since the last good answer, and when that answer came. */
export function getApiHealth() {
  const one = (api) => ({ lastFailure: lastApiFailure[api], failuresInARow: failuresInARow[api], lastSuccessAt: lastApiSuccessAt[api] });
  return { train: one('train'), bus: one('bus'), metrobus: one('metrobus') };
}

export function getApiDiagnostics() {
  return { ...lastApiFailure };
}

function describeApiFailures() {
  const parts = Object.entries(lastApiFailure)
    .filter(([, f]) => f)
    .map(([api, f]) => `${api}: ${f.kind}${f.status ? ` (${f.status})` : ''} at ${f.at}`);
  return parts.length ? parts.join('; ') : 'none';
}

/**
 * Collects non-sensitive client diagnostic information to assist debugging issues reported in feedback.
 * Includes platform (iOS/Android/Web/PWA), device summary, screen resolution, timezone, language, and app version.
 */
export function getClientDiagnostics(language) {
  let platform = 'Web Browser';
  try {
    if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform?.()) {
      platform = Capacitor.getPlatform?.() === 'ios' ? 'iOS Native App' : isPlayBuild() ? 'Android Play' : 'Android Native App';
    } else if (
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone)
    ) {
      platform = 'Web (Home Screen PWA)';
    }
  } catch {
    // ignore
  }

  const timezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown';
    } catch {
      return 'Unknown';
    }
  })();

  const screenInfo = typeof window !== 'undefined'
    ? `${window.innerWidth}x${window.innerHeight} (dpr: ${window.devicePixelRatio || 1})`
    : 'N/A';

  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';

  let device = 'Unknown';
  if (/iPhone/i.test(userAgent)) device = 'iPhone';
  else if (/iPad/i.test(userAgent)) device = 'iPad';
  else if (/Android/i.test(userAgent)) device = 'Android Device';
  else if (/Macintosh|Mac OS X/i.test(userAgent)) device = 'Mac';
  else if (/Windows/i.test(userAgent)) device = 'Windows PC';
  else if (/Linux/i.test(userAgent)) device = 'Linux';

  return {
    platform,
    device,
    language: language || (typeof navigator !== 'undefined' ? navigator.language : 'es'),
    timezone,
    screen: screenInfo,
    appVersion: APP_RELEASE,
    gitSha: typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : '',
    userAgent,
    apiFailures: describeApiFailures(),
    timestamp: new Date().toISOString(),
  };
}
