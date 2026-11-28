// The one public entry point of the journey planner (#171). Planning is on the device and makes no network requests (ADR-0014).
// Timetables load lazily on the first plan; the network index is built once and kept in memory.
import { loadStationTimetable, loadStopTimetable } from '../stationTimetableData';
import { buildNetwork } from './buildNetwork';
import { plan } from './plan';

const lineIds = (glob) => Object.keys(glob).map((p) => p.match(/\/L([^/]+)\.json$/)[1]);
const METRO_LINES = lineIds(import.meta.glob('../../data/station-timetables/L*.json'));
const BUS_LINES = lineIds(import.meta.glob('../../data/stop-timetables/L*.json'));

let network = null;
const getNetwork = () => { network ??= loadNetwork().catch((err) => { network = null; throw err; }); return network; };

const loadNetwork = async () => {
  const [metro, bus, gtfs, emt] = await Promise.all([
    loadStationTimetable(METRO_LINES),
    loadStopTimetable(BUS_LINES),
    import('../../data/gtfs_expanded.json'),
    import('../../data/emt_stops.json'),
  ]);
  // Metro ids are the GTFS stop_id (the timetable id space), never paradas_api ids.
  const metroPlaces = {};
  for (const f of gtfs.default.features) {
    if (f.geometry.type === 'Point' && f.properties.stop_id != null) metroPlaces[f.properties.stop_id] = { name: f.properties.name, coordinates: f.geometry.coordinates };
  }
  const busPlaces = {};
  for (const s of emt.default) busPlaces[s.stopCode] = { name: s.stopName, coordinates: s.coordinates };
  return buildNetwork({ metro: { ...metro, places: metroPlaces }, bus: { ...bus, places: busPlaces } });
};

/** The loaded network index (exposed for tests that check id spaces). */
export { getNetwork };

/**
 * Plan a Journey for leaving now.
 * @param {import('./journeyShape').Place} from the Origin (the user fix)
 * @param {import('./journeyShape').Place} to a station, a bus stop or a pin
 * @returns {Promise<import('./journeyShape').JourneyPlan>}
 */
export const planJourney = async (from, to, when = new Date()) => {
  return plan(await getNetwork(), from, to, when);
};
