// Live Renfe trains for the Valencia area (#214, ADR-0020): GTFS-RT positions joined to trip updates by tripId, and
// the on-demand `salidas` board of one station. Nothing here polls: the caller asks, and a 30 s cache with in-flight
// dedup (the emtArrivalService pattern) keeps repeated asks to one set of requests. A failing feed gives an empty
// result, never an exception.
import { Capacitor } from '@capacitor/core';
import stations from '../data/renfe/stations.json';

export { trainNumber } from '../utils/renfeTrainNumber.js';

export const RENFE_CACHE_TTL_MS = 30000;
const FETCH_TIMEOUT_MS = 8000;
const BOX_MARGIN_DEG = 0.02;
// The service area is the box around the Valencia Cercanias stations (#213), so it follows the bundled data.
export const VALENCIA_BOX = {
  minLat: Math.min(...stations.map((s) => s.lat)) - BOX_MARGIN_DEG,
  maxLat: Math.max(...stations.map((s) => s.lat)) + BOX_MARGIN_DEG,
  minLon: Math.min(...stations.map((s) => s.lon)) - BOX_MARGIN_DEG,
  maxLon: Math.max(...stations.map((s) => s.lon)) + BOX_MARGIN_DEG,
};
// The LD feed's header timestamp runs about an hour behind (observed 2026-12-16). Only a lag near that is corrected,
// so the fix does nothing once Renfe repairs its clock.
const LD_OFFSET_S = 3600;
const LD_LAG_RANGE_S = [1800, 5400];
const REGIONAL_LINE = 'Regional';

// Native calls Renfe directly (CapacitorHttp has no CORS limit, as for FGV); the browser goes through /api/renfe.
const BASE = {
  gtfsrt: Capacitor.isNativePlatform() ? 'https://gtfsrt.renfe.com' : '/api/renfe',
  realtime: Capacitor.isNativePlatform() ? 'https://tiempo-real.renfe.com' : '/api/renfe',
};
const NATIVE_HEADERS = Capacitor.isNativePlatform()
  ? { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' }
  : {};

/** One JSON feed, or null on any failure (network, status, HTML body). */
async function getJson(url) {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...NATIVE_HEADERS }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

const inBox = (p) => p
  && p.latitude >= VALENCIA_BOX.minLat && p.latitude <= VALENCIA_BOX.maxLat
  && p.longitude >= VALENCIA_BOX.minLon && p.longitude <= VALENCIA_BOX.maxLon;

/** Trains of one feed pair, inside the box. `isLd`: no per-train timestamp, no line label, header clock to correct. */
function trainsOf(positions, updates, isLd) {
  const byTrip = new Map((updates?.entity ?? []).map((e) => [e?.tripUpdate?.trip?.tripId, e.tripUpdate]));
  let headerTs = Number(positions?.header?.timestamp);
  if (isLd) {
    const lag = Date.now() / 1000 - headerTs;
    if (lag > LD_LAG_RANGE_S[0] && lag < LD_LAG_RANGE_S[1]) headerTs += LD_OFFSET_S;
  }
  const out = [];
  for (const { vehicle: v } of (positions?.entity ?? []).filter(Boolean)) {
    if (!v?.trip?.tripId || !inBox(v.position)) continue; // a malformed entity is skipped, not fatal
    const update = byTrip.get(v.trip?.tripId);
    const next = update?.stopTimeUpdate?.[0];
    const label = v.vehicle?.label ?? '';
    const platform = /PLATF\.\((\w+)\)/.exec(label)?.[1];
    const ts = (isLd ? headerTs : Number(v.timestamp) || headerTs) * 1000;
    out.push({
      tripId: v.trip.tripId,
      line: isLd ? REGIONAL_LINE : (/^([A-Za-z]+\d+[a-z]?)-/.exec(label)?.[1] ?? null),
      lat: v.position.latitude,
      lon: v.position.longitude,
      ts,
      nextStop: (next?.stopId ?? v.stopId) ? `renfe:${next?.stopId ?? v.stopId}` : null,
      delaySec: update?.delay ?? next?.arrival?.delay ?? null,
      ...(platform && { platform }),
    });
  }
  return out;
}

let cache = null; // { at, trains }
let inFlight = null;

export function clearRenfeCache() {
  cache = null;
  inFlight = null;
}

async function loadTrains() {
  const g = BASE.gtfsrt;
  const [vp, tu, vpLd, tuLd] = await Promise.all(
    ['vehicle_positions', 'trip_updates', 'vehicle_positions_LD', 'trip_updates_LD'].map((f) => getJson(`${g}/${f}.json`)),
  );
  // Nothing answered: not cached, so the next ask tries again.
  if (!vp && !vpLd) return null;
  return [...trainsOf(vp, tu, false), ...trainsOf(vpLd, tuLd, true)];
}

/** Valencia-area Renfe trains from the four GTFS-RT feeds. Empty when no feed answers. */
export function fetchRenfeTrains() {
  if (cache && Date.now() - cache.at < RENFE_CACHE_TTL_MS) return Promise.resolve(cache.trains);
  if (!inFlight) {
    const startedAt = Date.now();
    inFlight = loadTrains()
      .then((trains) => {
        if (trains) cache = { at: startedAt, trains };
        return trains ?? [];
      })
      .catch(() => [])
      .finally(() => { inFlight = null; });
  }
  return inFlight;
}

// "16-12-2026 11:30:00" in Madrid time; both stamps share the zone, so their difference needs no conversion.
const salidaMs = (s) => {
  const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)$/.exec(s ?? '');
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]) : null;
};

/** Departures of one station (`renfe:65000` or `65000`), on demand. Empty when the feed fails. */
export async function fetchRenfeSalidas(stationId) {
  const id = String(stationId).replace(/^renfe:/, '');
  if (!/^\d{5}$/.test(id)) return []; // Renfe stop ids are 5 digits
  const data = await getJson(`${BASE.realtime}/renfe-json-cutter/write/salidas/estacion/${id}.json`);
  return (data?.estacion?.salidas ?? []).map((s) => {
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
}
