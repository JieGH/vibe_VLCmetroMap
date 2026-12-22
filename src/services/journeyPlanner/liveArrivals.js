// Live Arrivals for a Ride Leg's boarding stop (#173), through the existing services and their caches only:
// Metro from the Arrival Memory (arrivalStore), EMT from SAE (20 s cache, in-flight dedupe). One call per stop;
// nothing here polls or fans out across stops (ADR-0011).
import arrivalStore from '../arrivalStore';
import { fetchStopArrivals } from '../emtArrivalService';
import { fetchMetrobusArrivals } from '../metrobusArrivalService';
import { getMetrobusStops } from '../../data/metrobusData';
import { loadRenfeTimetable } from '../stationTimetableData';
import { fetchRenfeTrains, fetchRenfeSalidas, cancelledTrainNumbers } from '../renfeLiveService';
import { renfeBoardRows } from '../renfeBoard';
import { serviceDayOf } from '../stationTimetable';
import { renfeRawId } from '../../utils/renfeTrainNumber';
import { isMetrobus, isRenfe, networkOf } from './legMode';

// The stop's own MetroBus lines from the snapshot: the service caches parsed rows for 20 s, so they must fit every Leg boarding there, not one Leg's lines.
let stopLines;
const metrobusLinesAt = async (leg) => {
  stopLines ||= getMetrobusStops().then((all) => new Map(all.map((s) => [s.stopCode, s.lines.map(String)]))).catch((e) => { stopLines = null; throw e; });
  return (await stopLines.catch(() => null))?.get(String(leg.from.id)) ?? leg.lines;
};

/**
 * The FGV live id of a Metro stop. The router's Metro ids are GTFS stop_id (122 is Ayora); live Metro uses the
 * paradas_api.json id space (Ayora is 22). They are joined by station name, as the Station sheet does.
 * @returns {number|null}
 */
export const metroLiveId = (stop) => arrivalStore.apiIdForName(stop.name);

// Renfe (#237): the board's own matching (renfeBoard) by train number, through the services' 30 s cache; the boarding station only, on demand.
// Rows: a delayed train `{ atMin, number, line, headsign, platform? }`, a train already past the station `{ passed, number, line }`, a scheduled train that has a platform `{ live: false, ... }`,
// a Cancelled Train of today `{ cancelled, atMin (its scheduled minute), number, line, headsign }` (#288; the set is read from the services' cache, no request).
const fetchRenfeArrivals = async (leg, toMin) => {
  const stationId = renfeRawId(leg.from.id);
  const now = new Date();
  const [timetable, trains, salidas] = await Promise.all([loadRenfeTimetable(leg.lines), fetchRenfeTrains(), fetchRenfeSalidas(stationId)]);
  const { minutes } = serviceDayOf(now);
  const nowMs = Math.floor(now.getTime() / 60000) * 60000; // the service-day minute has no seconds
  return renfeBoardRows({ timetable, stationId, now, trains, salidas, cancelled: cancelledTrainNumbers(), withPassed: true })
    .filter((r) => !r.tomorrow && (r.passed || r.live || r.platform || r.cancelled)) // tomorrow's run has today's number: it would overwrite today's row in the merge
    .map((r) => (r.passed ? { passed: true, number: r.number, line: r.line }
      : { atMin: toMin(nowMs + (r.min - minutes) * 60000), live: r.live, ...(r.cancelled && { cancelled: true }), number: r.number, line: r.line, headsign: r.destination, ...(r.platform && { platform: r.platform }) }));
};

/**
 * Every live departure at a Ride Leg's boarding stop, as service-day minutes. One answer serves all Legs that board there:
 * liveJourney picks each Leg's own rows.
 * @param {import('./journeyShape').RideLeg} leg
 * @param {(wallMs: number) => number} toMin wall clock to service-day minutes
 * @returns {Promise<{atMin: number, line: string, headsign: string}[]>}
 */
export const fetchLegArrivals = async (leg, toMin) => {
  if (import.meta.env.DEV && globalThis.__xarxaSim) return globalThis.__xarxaSim.live?.(leg, toMin) ?? []; // GPS emulator (src/dev/gpsSim)
  if (isRenfe(leg.mode)) return fetchRenfeArrivals(leg, toMin);
  let rows;
  if (leg.mode === 'metro') {
    if (metroLiveId(leg.from) == null) return [];
    const trains = await arrivalStore.getStationArrivals({ name: leg.from.name });
    rows = trains.map((a) => ({ line: String(a.line), headsign: a.destination, wallMs: a.targetTimestamp }));
  } else {
    // MetroBus has its own service (own cache and refusal tracker); an outage answers [] there, so the Leg keeps its timetable.
    const buses = await (isMetrobus(networkOf(leg)) ? fetchMetrobusArrivals(leg.from.id, { lines: await metrobusLinesAt(leg) }) : fetchStopArrivals(leg.from.id));
    rows = buses.map((a) => ({ line: String(a.line), headsign: a.destination, wallMs: a.targetTimestamp, seenMs: a.seenAt, ...(a.latitude != null && { lonLat: [a.longitude, a.latitude] }) }));
  }
  return rows.map((r) => ({ atMin: toMin(r.wallMs), line: r.line, headsign: r.headsign, targetMs: r.wallMs, ...(r.seenMs != null && { seenMs: r.seenMs }), ...(r.lonLat && { lonLat: r.lonLat }) }));
};
