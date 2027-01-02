// Live Renfe trains for the Valencia area (#214, ADR-0020): GTFS-RT positions joined to trip updates by tripId, and
// the on-demand `salidas` board of one station. Nothing here polls: the caller asks, and a 30 s cache with in-flight
// dedup (the emtArrivalService pattern) keeps repeated asks to one set of requests. A failing feed gives an empty
// result, never an exception.
import { Capacitor } from '@capacitor/core';
import { ROW_LIVE_MS } from '../utils/liveRow.js';
import { classifyFetchFailure } from '../utils/apiRefusal.js';
import { renfeStopId, renfeRawId, trainNumber } from '../utils/renfeTrainNumber.js';

export { trainNumber } from '../utils/renfeTrainNumber.js';

export const RENFE_CACHE_TTL_MS = 30000;
const FETCH_TIMEOUT_MS = 8000;
// The service area: the box around the Valencia Cercanias stations (#213) plus a margin; a test keeps it in step with stations.json,
// which is not imported here so this service never loads it.
export const VALENCIA_BOX = { minLat: 38.8577, maxLat: 40.4917, minLon: -1.2225, maxLon: 0.4758 };

// Native calls Renfe directly (CapacitorHttp has no CORS limit, as for FGV); the browser goes through /api/renfe.
const BASE = {
  gtfsrt: Capacitor.isNativePlatform() ? 'https://gtfsrt.renfe.com' : '/api/renfe',
  realtime: Capacitor.isNativePlatform() ? 'https://tiempo-real.renfe.com' : '/api/renfe',
};
const NATIVE_HEADERS = Capacitor.isNativePlatform()
  ? { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' }
  : {};

/** One JSON feed as `{ data }`, or `{ data: null, failure }` on any failure: the kind of classifyFetchFailure. */
async function getJson(url) {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...NATIVE_HEADERS }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const body = await res.text().catch(() => '');
    try { if (res.ok) return { data: JSON.parse(body) }; } catch { /* classified below */ }
    return { data: null, failure: classifyFetchFailure({ status: res.status, body, headers: res.headers })?.kind ?? 'server-error' };
  } catch (error) {
    return { data: null, failure: classifyFetchFailure({ error }).kind };
  }
}

const inBox = (p) => p
  && p.latitude >= VALENCIA_BOX.minLat && p.latitude <= VALENCIA_BOX.maxLat
  && p.longitude >= VALENCIA_BOX.minLon && p.longitude <= VALENCIA_BOX.maxLon;

/** Trains of the feed pair, inside the box. */
function trainsOf(positions, updates) {
  const byTrip = new Map((updates?.entity ?? []).map((e) => [e?.tripUpdate?.trip?.tripId, e.tripUpdate]));
  const headerTs = Number(positions?.header?.timestamp);
  const out = [];
  for (const { vehicle: v } of (positions?.entity ?? []).filter(Boolean)) {
    if (!v?.trip?.tripId || !inBox(v.position)) continue; // a malformed entity is skipped, not fatal
    const update = byTrip.get(v.trip?.tripId);
    const next = update?.stopTimeUpdate?.[0];
    const label = v.vehicle?.label ?? '';
    const platform = /PLATF\.\((\w+)\)/.exec(label)?.[1];
    const ts = (Number(v.timestamp) || headerTs) * 1000;
    out.push({
      tripId: v.trip.tripId,
      line: /^([A-Za-z]+\d+[a-z]?)-/.exec(label)?.[1] ?? null,
      lat: v.position.latitude,
      lon: v.position.longitude,
      ts,
      // The vehicle's own stop is the current or incoming one; the first stopTimeUpdate is the stop after it.
      nextStop: (v.stopId ?? next?.stopId) ? renfeStopId(v.stopId ?? next?.stopId) : null,
      // Kept for a feed that sends delay again.
      delaySec: update?.delay ?? next?.arrival?.delay ?? null,
      // Since 2026-12 trip_updates has only the predicted arrival, no delay (#253); `withTimetableDelay` works the delay out against the timetable for the board, markers and train panel.
      ...(next?.arrival?.time && next.stopId && { nextArrival: { stopId: renfeStopId(next.stopId), at: Number(next.arrival.time) * 1000 } }),
      ...(platform && { platform }),
    });
  }
  return out;
}

// The last good answer while it is younger than ROW_LIVE_MS, else empty.
const lastGood = (hit) => (hit && Date.now() - hit.at < ROW_LIVE_MS ? hit.trains ?? hit.rows : []);

// A Cercanias trip id starts with its network number: 40 is Valencia (ADR-0025).
const VALENCIA_NETWORK = '40';
/** Train numbers whose Valencia trips the feed marks CANCELED and that no other trip runs (it sends only a trip id, with no stop, time or running day).
 * A trip of the same number in trip_updates that is not cancelled, or on a position of a different trip id, is another part of the train still running (ADR-0025 decision 5);
 * a position on the cancelled trip itself is only where the vehicle stands, so it does not save the train. */
const cancelledOf = (updates, positions) => {
  const valencia = (id) => id?.startsWith(VALENCIA_NETWORK);
  const trips = (updates?.entity ?? []).map((e) => e?.tripUpdate?.trip).filter((trip) => valencia(trip?.tripId));
  const off = new Set(trips.filter((trip) => trip.scheduleRelationship === 'CANCELED').map((trip) => trip.tripId));
  const running = new Set([
    ...trips.filter((trip) => !off.has(trip.tripId)).map((trip) => trip.tripId),
    ...(positions?.entity ?? []).map((e) => e?.vehicle?.trip?.tripId).filter((id) => valencia(id) && !off.has(id)),
  ].map(trainNumber));
  return new Set([...off].map(trainNumber).filter((n) => n && !running.has(n)));
};

let cache = null; // { at, trains, cancelled, cancelledAt }
let failure = null; // of the last request, null when it answered
let inFlight = null;

export function clearRenfeCache() {
  cache = null;
  failure = null;
  inFlight = null;
  salidasCache.clear();
  salidasInFlight.clear();
  salidasFailures.clear();
}

async function loadTrains() {
  const g = BASE.gtfsrt;
  const [positions, updates] = await Promise.all(['vehicle_positions', 'trip_updates'].map((f) => getJson(`${g}/${f}.json`)));
  const [vp, tu] = [positions.data, updates.data];
  failure = vp ? null : positions.failure ?? 'server-error';
  // Nothing answered: not cached, so the next ask tries again. Long-distance (_LD) feeds are not fetched: no long-distance trains on the map.
  if (!vp) return null;
  return { trains: trainsOf(vp, tu), cancelled: tu ? cancelledOf(tu, vp) : null }; // null: trip_updates failed, the caller keeps the last set
}

// `report` hears whether the answer came from a feed (null) or which failure the last request had; the rows alone cannot say.
const told = (rows, report, failed) => (report ? rows.then((r) => { report(failed()); return r; }) : rows);

/** Valencia-area Renfe trains from the two GTFS-RT feeds. Empty when no feed answers. `force` skips the cache, not the request in flight. */
export function fetchRenfeTrains({ force, report } = {}) {
  const failed = () => failure;
  if (!force && cache && Date.now() - cache.at < RENFE_CACHE_TTL_MS) return told(Promise.resolve(cache.trains), report, failed);
  if (!inFlight) {
    const startedAt = Date.now();
    inFlight = loadTrains()
      .then((loaded) => {
        if (loaded) {
          // trip_updates failing alone keeps the last set until it is ROW_LIVE_MS old, counted from the last good trip_updates.
          const kept = cache && Date.now() - cache.cancelledAt < ROW_LIVE_MS ? cache : null;
          const { cancelled, cancelledAt } = loaded.cancelled ? { cancelled: loaded.cancelled, cancelledAt: startedAt } : kept ?? { cancelled: new Set(), cancelledAt: startedAt };
          cache = { at: startedAt, trains: loaded.trains, cancelled, cancelledAt };
          return loaded.trains;
        }
        return lastGood(cache); // one failed poll must not turn every row yellow; `at` stays, so the next ask refetches
      })
      .catch(() => lastGood(cache))
      .finally(() => { inFlight = null; });
  }
  return told(inFlight, report, failed);
}

/** Cancelled Valencia train numbers from the last feed answer, with no request: the boards call it after fetchRenfeTrains. Empty once that answer is older than ROW_LIVE_MS. */
export const cancelledTrainNumbers = () => (cache && Date.now() - cache.cancelledAt < ROW_LIVE_MS ? cache.cancelled : new Set());

// "16-12-2026 11:30:00" in Madrid time; both stamps share the zone, so their difference needs no conversion.
const salidaMs = (s) => {
  const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)$/.exec(s ?? '');
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]) : null;
};

const salidasCache = new Map(); // station id -> { at, rows }
const salidasInFlight = new Map();
const salidasFailures = new Map(); // station id -> failure of the last request

async function loadSalidas(id) {
  const { data, failure: failed } = await getJson(`${BASE.realtime}/renfe-json-cutter/write/salidas/estacion/${id}.json`);
  const rows = (data?.estacion?.salidas ?? []).map((s) => {
    const planned = salidaMs(s.horaSalidaPlanificada ?? s.horaSalida);
    const real = salidaMs(s.horaSalidaReal);
    return {
      tripId: s.tripId,
      line: s.linea,
      destination: s.destinoNombre,
      scheduled: s.horaSalidaPlanificada ?? s.horaSalida,
      delaySec: planned !== null && real !== null ? (real - planned) / 1000 : null,
      ...(s.via && { platform: String(s.via) }),
    };
  });
  if (data == null) salidasFailures.set(id, failed ?? 'server-error');
  else salidasFailures.delete(id);
  return { rows, ok: data != null };
}

/** Departures of one station (`renfe:65000` or `65000`), on demand, cached 30 s per station with in-flight dedup. Empty when the feed fails (not cached). */
export function fetchRenfeSalidas(stationId, { force, report } = {}) {
  const id = renfeRawId(stationId);
  const failed = () => salidasFailures.get(id) ?? null;
  if (!/^\d{5}$/.test(id)) return Promise.resolve([]); // Renfe stop ids are 5 digits
  const hit = salidasCache.get(id);
  if (!force && hit && Date.now() - hit.at < RENFE_CACHE_TTL_MS) return told(Promise.resolve(hit.rows), report, failed);
  if (!salidasInFlight.has(id)) {
    const startedAt = Date.now();
    salidasInFlight.set(id, loadSalidas(id)
      .then(({ rows, ok }) => { if (ok) { salidasCache.set(id, { at: startedAt, rows }); return rows; } return lastGood(salidasCache.get(id)); })
      .catch(() => lastGood(salidasCache.get(id)))
      .finally(() => salidasInFlight.delete(id)));
  }
  return told(salidasInFlight.get(id), report, failed);
}
