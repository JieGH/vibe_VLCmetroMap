// MetroBus live estimations and stop timetables (ADR-0018, issue #195).
// On demand only, like EMT (ADR-0011): nothing here polls. A call happens when a board asks for it.

import { classifyFetchFailure, createRefusalTracker } from '../utils/apiRefusal';
import { recordApiFailure, recordApiRequest, recordApiSuccess } from '../utils/diagnostics';
import { projectEmtArrivals } from './emtArrivalService';
import { FILL_WINDOW_MIN, SERVICE_END_GRACE_MIN, departuresFor, serviceDayOf } from './stationTimetable';
import { servicesOnDay } from '../utils/dayKey';
import liveNames from '../data/metrobus-live-destinations.json';

export const METROBUS_CACHE_TTL_MS = 20000;
export const METROBUS_TIMEOUT_MS = 4500;
// A busy stop's timetable is up to ~100 KB, sent uncompressed at about 80 ms per KB (5-8 s, #203), so it gets its own, longer timeout.
export const METROBUS_TIMETABLE_TIMEOUT_MS = 20000;
export const METROBUS_BASE_URL = 'https://api.softoursistemas.com/metrobus';

const estimationCache = new Map(); // code -> { arrivals, timestamp }
const timetableCache = new Map(); // `${code}|${dayKey}` -> departures
const inFlight = new Map(); // request key -> Promise
const lastFailure = new Map(); // `est|code` or `times|code` -> failure kind of that call's last fetch

// The MetroBus side of emtOutages.
export const metrobusOutages = new Map();

// Its own tracker and diagnostics channel, so a MetroBus failure never reads as EMT's.
export const metrobusRefusal = createRefusalTracker();

/** Failure kind of the last estimations ('est') or timetable ('times') fetch for a stop, or null when it succeeded or never ran. */
export function getMetrobusLastFailure(stopCode, call = 'est') {
  return lastFailure.get(`${call}|${stopCode}`) ?? null;
}

export function clearMetrobusCache() {
  estimationCache.clear();
  timetableCache.clear();
  inFlight.clear();
  lastFailure.clear();
  metrobusOutages.clear();
  metrobusRefusal.recordSuccess();
}

/** Short name in the line list for an estimation's line: exact, then without its trailing letter, else its own. */
export function matchMetrobusLine(name, lines = []) {
  if (lines.includes(name)) return name;
  const bare = name.replace(/[A-Za-z]$/, '');
  return bare !== name && lines.includes(bare) ? bare : name;
}

const toNumber = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

/** Parses the estimation JSON into EMT-shaped rows, each with an absolute targetTimestamp. */
export function parseMetrobusEstimations(data, { lines = [], now = new Date() } = {}) {
  if (!Array.isArray(data)) return [];
  const rows = [];
  for (const entry of data) {
    const line = matchMetrobusLine(String(entry.line ?? ''), lines);
    if (!line) continue;
    for (const e of entry.estimations ?? []) {
      const minutes = toNumber(e.minutesToArrival);
      if (minutes === undefined) continue;
      const dueSeconds = minutes * 60;
      const row = {
        line,
        destination: entry.route ?? '',
        dueSeconds,
        targetTimestamp: now.getTime() + dueSeconds * 1000,
        seenAt: now.getTime(),
        minutes,
        isDue: dueSeconds <= 60,
        isLive: true,
        wheelchair: false,
        vehicleId: e.vehicleId,
        occupancy: e.ocupacion,
      };
      const latitude = toNumber(e.almex?.latitude);
      const longitude = toNumber(e.almex?.longitude);
      if (latitude !== undefined && longitude !== undefined) Object.assign(row, { latitude, longitude });
      rows.push(row);
    }
  }
  return rows.sort((a, b) => a.dueSeconds - b.dueSeconds);
}

/**
 * Scheduled Departures in the shape StationTimetable takes for EMT stops. Hour keys run 05..29 and all belong to one
 * Service Day, so min is simply hour*60+minute. pickup_type is ignored; terminus rows are skipped like departuresFor does.
 */
export function parseMetrobusTimetable(data) {
  const out = [];
  for (const [hour, rows] of Object.entries(data ?? {})) {
    for (const r of rows ?? []) {
      if (r.isLastStop) continue;
      const min = Number(hour) * 60 + Number(r.minute);
      if (Number.isNaN(min)) continue;
      const headsign = r.stop_headsign || r.direction || '';
      out.push({ min, line: r.route_short_name, headsign: liveNames[r.route_short_name]?.[headsign] ?? headsign, start: min });
    }
  }
  const lineLast = {};
  out.forEach((d) => { lineLast[d.line] = Math.max(lineLast[d.line] ?? 0, d.min); });
  return out.map((d) => ({ ...d, lineLast: lineLast[d.line] })).sort((a, b) => a.min - b.min);
}

/** One GET with timeout, failure bookkeeping and the refusal backoff. Resolves to parsed JSON, or null on any failure. */
async function request(code, failKey, path, { timeoutMs = METROBUS_TIMEOUT_MS, fetchFn = globalThis.fetch } = {}) {
  if (!metrobusRefusal.tryAcquire()) {
    lastFailure.set(failKey, 'blocked'); // while refused, the caller falls back to cache; not a new network failure
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const fail = (verdict) => {
    lastFailure.set(failKey, verdict.kind);
    recordApiFailure('metrobus', verdict);
    metrobusRefusal.recordFailure(verdict.kind, code);
    return null;
  };
  try {
    recordApiRequest('metrobus');
    const headers = { Accept: 'application/json' };
    if (typeof navigator === 'undefined' || typeof window === 'undefined') {
      headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    }
    const response = await fetchFn(`${METROBUS_BASE_URL}${path}`, { signal: controller.signal, headers });
    // A good status with a body that dies midway is a failure (catch below); an error status reads leniently for the classifier.
    const body = (response.ok ? await response.text?.() : await response.text?.().catch(() => '')) ?? '';
    const verdict = classifyFetchFailure({ status: response.status, body, headers: response.headers });
    if (!response.ok || verdict) return fail(verdict ?? { kind: 'server-error', status: response.status });
    if (body.trim() === '') return fail({ kind: 'unreachable', status: response.status }); // a valid answer is at least [] or {}
    metrobusRefusal.recordSuccess();
    lastFailure.delete(failKey);
    recordApiSuccess('metrobus');
    return JSON.parse(body);
  } catch (error) {
    return fail(classifyFetchFailure({ error }));
  } finally {
    clearTimeout(timer);
  }
}

const fallback = (code) => (estimationCache.has(code) ? projectEmtArrivals(estimationCache.get(code).arrivals) : []);

/** Cached estimations for a stop while fresh, counted to the present, or null. */
export function getMetrobusCachedArrivals(stopCode) {
  const entry = estimationCache.get(String(stopCode));
  return entry && Date.now() - entry.timestamp < METROBUS_CACHE_TTL_MS ? projectEmtArrivals(entry.arrivals) : null;
}

/**
 * Live estimations for a MetroBus stop: 20 s cache, in-flight deduplication, refusal backoff.
 * @param {Object} [options] lines (short names of the line list, for 161A to 161), forceRefresh, timeoutMs, fetchFn, now
 */
export async function fetchMetrobusArrivals(stopCode, options = {}) {
  const code = String(stopCode ?? '').trim();
  if (!code) return [];
  if (!options.forceRefresh) {
    const cached = getMetrobusCachedArrivals(code);
    if (cached) return cached;
  }
  const key = `est|${code}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = (async () => {
    const data = await request(code, `est|${code}`, `/estimacion/ocupacion/${encodeURIComponent(code)}`, options);
    if (data === null) return fallback(code);
    const arrivals = parseMetrobusEstimations(data, { lines: options.lines, now: options.now ?? new Date() });
    estimationCache.set(code, { arrivals, timestamp: Date.now() });
    return arrivals;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

/** Today's Scheduled Departures at a stop, cached in memory per stop and Service Day. [] when the call fails. */
export async function fetchMetrobusTimetable(stopCode, options = {}) {
  const code = String(stopCode ?? '').trim();
  if (!code) return [];
  const dayKey = serviceDayOf(options.now ?? new Date()).key;
  const cacheKey = `${code}|${dayKey}`;
  if (timetableCache.has(cacheKey)) return timetableCache.get(cacheKey);
  const key = `times|${cacheKey}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = (async () => {
    const data = await request(code, `times|${code}`, `/stops/code/${encodeURIComponent(code)}/times?date=${dayKey}`, { timeoutMs: METROBUS_TIMETABLE_TIMEOUT_MS, ...options });
    if (data === null) return [];
    const departures = parseMetrobusTimetable(data);
    timetableCache.set(cacheKey, departures);
    return departures;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

/** Scheduled Departures in the next 2 h for the lines that have no live estimation: the Now-tab fallback per line. */
export function metrobusTimetableFill(departures, arrivals, lines = [], now = new Date()) {
  const { minutes } = serviceDayOf(now);
  const live = new Set(arrivals.map((a) => a.line));
  return departures.filter((d) => d.min >= minutes && d.min <= minutes + FILL_WINDOW_MIN && !live.has(matchMetrobusLine(d.line, lines)));
}

// True once every scheduled departure is past by the grace of a late last bus; empty could be a night-only stop or a failed load, so it is not "ended".
export function metrobusServiceEnded(departures, now = new Date()) {
  const { minutes } = serviceDayOf(now);
  return departures.length > 0 && !departures.some((d) => d.min >= minutes - SERVICE_END_GRACE_MIN);
}

/**
 * Departures at a stop from the bundled timetable (#204), in the shape parseMetrobusTimetable returns. A day in the
 * build week uses its own service; any other day uses the service of its weekday.
 */
export function bundledMetrobusDepartures({ calendar, lines }, stopCode, now = new Date()) {
  const { key } = serviceDayOf(now);
  return departuresFor(lines, { dates: { [key]: servicesOnDay(calendar, key) } }, String(stopCode), key)
    .map(({ min, line, headsign, start, lineLast }) => ({ min, line, headsign, start, lineLast }));
}
