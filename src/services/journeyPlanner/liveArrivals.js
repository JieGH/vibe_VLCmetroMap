// Live Arrivals for a Ride Leg's boarding stop (#173), through the existing services and their caches only:
// Metro from the Arrival Memory (arrivalStore), EMT from SAE (20 s cache, in-flight dedupe). One call per stop;
// nothing here polls or fans out across stops (ADR-0011).
import arrivalStore from '../arrivalStore';
import { fetchStopArrivals } from '../emtArrivalService';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// The timetable and live spell a terminus alike up to accents and punctuation, or one contains the other ("Torrent" / "Torrent Av.").
const sameTerminus = (a, b) => {
  const x = norm(a);
  const y = norm(b);
  return Boolean(x && y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)))));
};

/**
 * The FGV live id of a Metro stop. The router's Metro ids are GTFS stop_id (122 is Ayora); live Metro uses the
 * paradas_api.json id space (Ayora is 22). They are joined by station name, as the Station sheet does.
 * @returns {number|null}
 */
export const metroLiveId = (stop) => arrivalStore.apiIdForName(stop.name);

/**
 * Live departures of the Ride Leg's Lines, in the direction the Leg rides, as service-day minutes.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {(wallMs: number) => number} toMin wall clock to service-day minutes
 * @returns {Promise<{atMin: number, line: string, headsign: string}[]>}
 */
export const fetchLegArrivals = async (leg, toMin) => {
  if (import.meta.env.DEV && globalThis.__xarxaSim) return globalThis.__xarxaSim.live?.(leg, toMin) ?? []; // GPS emulator (src/dev/gpsSim)
  let rows;
  if (leg.mode === 'metro') {
    if (metroLiveId(leg.from) == null) return [];
    const trains = await arrivalStore.getStationArrivals({ name: leg.from.name });
    rows = trains.map((a) => ({ line: String(a.line), headsign: a.destination, wallMs: a.targetTimestamp }));
  } else {
    const at = Date.now();
    const buses = await fetchStopArrivals(leg.from.id);
    rows = buses.map((a) => ({ line: String(a.line), headsign: a.destination, wallMs: at + a.dueSeconds * 1000 }));
  }
  const headsigns = (line) => [...leg.departures.filter((d) => d.line === line).map((d) => d.headsign), leg.headsign];
  return rows
    .filter((r) => leg.lines.includes(r.line) && headsigns(r.line).some((h) => sameTerminus(h, r.headsign)))
    .map((r) => ({ atMin: toMin(r.wallMs), line: r.line, headsign: r.headsign }));
};
