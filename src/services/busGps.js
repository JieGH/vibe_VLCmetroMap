// Live bus positions of one EMT line for the Journey marker (#192), from the city's ArcGIS layer 384 (Seguimiento_EMT).
// On demand and for one line only. The layer is rewritten about every 30 s, so an answer is reused for 30 s and a failed
// attempt counts too: at most 2 requests a minute. It never touches the arrival diagnostics (recordApi*): a GPS failure
// must not read as an EMT arrivals problem, and the Journey does not depend on it.
//
// The Date header is not readable cross-origin (the layer exposes only Access-Control-Allow-Origin/Credentials), so on the
// web and in Capacitor the clock of a response is read from its rows (resolveSnapshotClock); the header only where it exists (Node).
import { classifyFetchFailure, createRefusalTracker } from '../utils/apiRefusal';
import { sameTerminus } from './journeyPlanner/terminusName';

const TTL_MS = 30000;
const SLACK_MS = 1000; // the 30 s poll timer may run a few ms early: it must not be skipped (F5)
const TIMEOUT_MS = 4500;
const LAST_GOOD_MAX_MS = 180000; // an older snapshot is not served and does not judge a partial answer
const PARTIAL_SHARE = 0.5; // fewer buses than this share of the last good snapshot is a rewrite in progress
const FRESHEST_TYPICAL_AGE_MS = 18000; // the freshest row of a response is 3 to 36 s old (median 18 s) in the recording
const BASE_URL = 'https://geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query';
const LINE_PATTERN = /^[A-Za-z0-9]{1,4}$/; // nothing else reaches the where clause

const lastGood = new Map(); // line -> { buses: [{ trayecto, lonLat, trueMs, fixDeviceMs }], fetchedAt }
const lastAttemptAt = new Map();
const inFlight = new Map();
let requestSeq = 0;

/** Whether the city server is refusing this network. Its own tracker: the arrival status stays out of it. */
export const busGpsRefusal = createRefusalTracker();

// Europe/Madrid UTC offset in ms at a UTC instant (3600000 or 7200000).
const madridFormat = new Intl.DateTimeFormat('en-US', { // built once: a board of 90 rows asks for each row
  timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});
export const madridOffsetMs = (utcMs) => {
  const parts = madridFormat.formatToParts(new Date(utcMs));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(utcMs / 1000) * 1000;
};

// `fecha` is the Valencia wall clock read as UTC, but some whole responses arrive as true UTC (ADR-0014): true UTC time of the fix.
const normalizeFecha = (fechaMs, nowMs) => {
  const offsetMs = madridOffsetMs(fechaMs - madridOffsetMs(nowMs));
  if (nowMs - fechaMs >= -(offsetMs / 2)) return Math.min(fechaMs, nowMs);
  // The wall clock repeats for an hour when DST ends: of the offsets that fit take the fix closest to, and not after, now.
  const fits = [3600000, 7200000].filter((off) => madridOffsetMs(fechaMs - off) === off).map((off) => fechaMs - off).filter((c) => c <= nowMs);
  return fits.length ? Math.max(...fits) : Math.min(fechaMs - offsetMs, nowMs);
};

// Without a readable Date: the offset is decided once from the median row (all rows of a response share one). "Now" is the
// device clock unless it is behind the freshest fix (a fix cannot be in the future): then the freshest fix plus its typical
// age. A device clock far ahead reads every fix as old, so GPS is lost, never shown stale as live.
const resolveSnapshotClock = (fechas, deviceNowMs) => {
  const median = [...fechas].sort((a, b) => a - b)[Math.floor(fechas.length / 2)];
  const offsetOf = (fecha) => madridOffsetMs(fecha - madridOffsetMs(deviceNowMs));
  const flipped = deviceNowMs - median < -(offsetOf(median) / 2);
  const raw = fechas.map((fecha) => (flipped ? fecha - offsetOf(fecha) : fecha));
  const newest = Math.max(...raw);
  const nowMs = deviceNowMs >= newest ? deviceNowMs : newest + FRESHEST_TYPICAL_AGE_MS;
  return { nowMs, fixTimes: raw.map((t) => Math.min(t, nowMs)) };
};

// An empty answer, or one with under half the buses of the last good snapshot. Nothing is partial without a last good one.
const isPartial = (count, previousCount) => previousCount > 0 && (count === 0 || count < previousCount * PARTIAL_SHARE);

const parseRows = (json, line) => (json.features ?? []).flatMap((f) => {
  const p = f?.properties;
  const c = f?.geometry?.coordinates;
  if (!p || String(p.linea).trim() !== line || !Number.isFinite(p.fecha) || !Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return [];
  return [{ fecha: p.fecha, trayecto: String(p.trayecto ?? '').trim(), lonLat: [c[0], c[1]] }];
});

// Fix times in this device's clock. A row that is the same fix as one of the last answer (a feed that stopped, or one bus that
// froze) keeps its device time, so its age grows; a new one is dated from the response's own clock, not the device's.
const readBuses = (json, line, dateHeaderMs, deviceNowMs, before = []) => {
  const rows = parseRows(json, line);
  if (!rows.length) return [];
  const { nowMs, fixTimes } = Number.isFinite(dateHeaderMs)
    ? { nowMs: dateHeaderMs, fixTimes: rows.map((r) => normalizeFecha(r.fecha, dateHeaderMs)) }
    : resolveSnapshotClock(rows.map((r) => r.fecha), deviceNowMs);
  const same = (r, trueMs) => (b) => b.trueMs === trueMs && b.trayecto === r.trayecto && b.lonLat[0] === r.lonLat[0] && b.lonLat[1] === r.lonLat[1];
  return rows.map((r, i) => ({
    trayecto: r.trayecto, lonLat: r.lonLat, trueMs: fixTimes[i],
    fixDeviceMs: before.find(same(r, fixTimes[i]))?.fixDeviceMs ?? deviceNowMs - Math.max(0, nowMs - fixTimes[i]),
  }));
};

// fixTimeMs in this device's clock, so `nowMs - fixTimeMs` is a true age however far off the device clock is.
const records = (snapshot) => snapshot.buses.map((b) => ({ lonLat: [...b.lonLat], trayecto: b.trayecto, fixTimeMs: b.fixDeviceMs }));

const freshGood = (line) => {
  const snap = lastGood.get(line);
  if (snap && Date.now() - snap.fetchedAt > LAST_GOOD_MAX_MS) lastGood.delete(line);
  return lastGood.get(line);
};
const fallback = (line) => { const snap = freshGood(line); return snap ? records(snap) : []; };

const noteFailure = (verdict) => busGpsRefusal.recordFailure(verdict.kind, `gps-${requestSeq++}`); // one line has one station: each request counts as its own

// One request, its body included, inside the timeout.
const fetchText = async (url, fetchFn) => {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, TIMEOUT_MS);
  });
  const run = (async () => {
    const response = await fetchFn(url, { signal: controller.signal, headers: { Accept: 'application/json, */*' } });
    return { response, text: await response.text() };
  })();
  run.catch(() => {}); // a late failure after the timeout is not news
  try { return await Promise.race([run, timeout]); } finally { clearTimeout(timer); }
};

/** Clears snapshots, timers and refusal state (tests). */
export const clearBusGps = () => {
  lastGood.clear();
  lastAttemptAt.clear();
  inFlight.clear();
  requestSeq = 0;
  busGpsRefusal.recordSuccess();
};

/**
 * The buses of one line: [{ lonLat, trayecto, fixTimeMs }] (fix time in this device's clock). A partial or empty answer is
 * ignored and the last good snapshot (at most 3 min old) served instead; so is a failure. [] when there is none.
 * `fetchFn` is for tests.
 */
export const getLineGps = async (line, { fetchFn = globalThis.fetch } = {}) => {
  const key = String(line ?? '').trim();
  if (!LINE_PATTERN.test(key)) return [];
  if (inFlight.has(key)) return inFlight.get(key);
  if (Date.now() - (lastAttemptAt.get(key) ?? -Infinity) < TTL_MS - SLACK_MS) return fallback(key);
  if (!busGpsRefusal.tryAcquire()) return fallback(key);

  lastAttemptAt.set(key, Date.now());
  const promise = (async () => {
    try {
      const params = new URLSearchParams({ where: `linea='${key}'`, outFields: '*', f: 'geoJSON' });
      const { response, text } = await fetchText(`${BASE_URL}?${params}`, fetchFn);
      const verdict = classifyFetchFailure({ status: response.status ?? (response.ok ? 200 : undefined), body: text, headers: response.headers });
      if (verdict) { noteFailure(verdict); return fallback(key); }
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON: handled below */ }
      // ArcGIS reports a query error as a 200 with an `error` object and no features.
      if (!json || json.error || !Array.isArray(json.features)) { noteFailure({ kind: 'server-error', status: 200 }); return fallback(key); }

      busGpsRefusal.recordSuccess();
      const fetchedAt = Date.now();
      const buses = readBuses(json, key, Date.parse(response.headers?.get?.('date') ?? ''), fetchedAt, freshGood(key)?.buses);
      if (isPartial(buses.length, freshGood(key)?.buses.length ?? 0)) return fallback(key);
      if (!buses.length) return [];
      lastGood.set(key, { buses, fetchedAt });
      return records(lastGood.get(key));
    } catch (error) {
      noteFailure(classifyFetchFailure({ error }));
      return fallback(key);
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, promise);
  return promise;
};

/**
 * Whether a fix whose `trayecto` ("Sant Isidre - Est.del Nord": origin - terminus) runs toward `headsign`. The terminus is
 * the part after the last " - " (or "-"); an empty name matches nothing. `line` is the Line of the route (aliases are per Line).
 */
export const matchesDirection = (trayecto, headsign, line) => {
  const text = String(trayecto ?? '');
  const spaced = text.lastIndexOf(' - ');
  return sameTerminus(spaced >= 0 ? text.slice(spaced + 3) : text.slice(text.lastIndexOf('-') + 1), headsign, line);
};
