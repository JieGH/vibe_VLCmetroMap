// The one public entry point of the journey planner (#171). Planning is on the device and makes no network requests (ADR-0014).
// Timetables load lazily on the first plan; the network index is built once and kept in memory.
import { loadStationTimetable, loadStopTimetable, loadMetrobusTimetable, loadRenfeTimetable } from '../stationTimetableData';
import { buildNetwork } from './buildNetwork';
import { plan, ACCESS_MAX_METRES } from './plan';
import { routeWalk, walkLengths, pathLength } from './walkRoute';
import { getDistance } from '../../utils/geoUtils';
import { renfeRouteOn } from '../../utils/renfeRouteSwitch';
import { renfeRawId } from '../../utils/renfeTrainNumber';
import { cancelledTrainNumbers } from '../renfeLiveService';

const ACCESS_PATH_MAX_METRES = 2 * ACCESS_MAX_METRES; // a street walk up to twice the straight reach
const DIRECT_MAX_METRES = 3000; // straight line: farther than this, a walk-only Journey is not worth routing

const lineIds = (glob) => Object.keys(glob).map((p) => p.match(/\/L([^/]+)\.json$/)[1]);
const METRO_LINES = lineIds(import.meta.glob('../../data/station-timetables/L*.json'));
const BUS_LINES = lineIds(import.meta.glob('../../data/stop-timetables/L*.json'));
const METROBUS_LINES = lineIds(import.meta.glob('../../data/metrobus-timetables/L*.json'));
const RENFE_LINES = lineIds(import.meta.glob('../../data/renfe/LC*.json'));

let network = null;
const getNetwork = () => { network ??= loadNetwork().catch((err) => { network = null; throw err; }); return network; };

const toPlaces = (stops) => Object.fromEntries(stops.map((s) => [s.stopCode, { name: s.stopName, coordinates: s.coordinates }]));

const loadNetwork = async () => {
  const [metro, bus, gtfs, emt, transfers] = await Promise.all([
    loadStationTimetable(METRO_LINES),
    loadStopTimetable(BUS_LINES),
    import('../../data/gtfs_expanded.json'),
    import('../../data/emt_stops.json'),
    import('../../data/walk-transfers.json').then((m) => m.default, () => null), // missing: transfers fall back to straight x DETOUR
  ]);
  // Metro ids are the GTFS stop_id (the timetable id space), never paradas_api ids.
  const metroPlaces = {};
  for (const f of gtfs.default.features) {
    if (f.geometry.type === 'Point' && f.properties.stop_id != null) metroPlaces[f.properties.stop_id] = { name: f.properties.name, coordinates: f.geometry.coordinates };
  }
  return buildNetwork({ metro: { ...metro, places: metroPlaces }, bus: { ...bus, places: toPlaces(emt.default) }, metrobus: await loadMetrobus(emt.default), renfe: renfeRouteOn() ? await loadRenfe() : undefined, transfers });
};

/** MetroBus (#206): its timetable, stops and Shared Stops. */
const loadMetrobus = async (emtStops) => {
  const [timetable, { default: stops }, { findSharedStops }] = await Promise.all([
    loadMetrobusTimetable(METROBUS_LINES), import('../../data/metrobus/stops.json'), import('../../data/metrobusData'),
  ]);
  return { ...timetable, places: toPlaces(stops), shared: findSharedStops(stops, emtStops) };
};

/** Renfe Cercanias (#241, off with ?renfeRoute=0): its timetable, with the station ids stripped of `renfe:` once, as the line patterns carry the bare ids. */
const loadRenfe = async () => {
  const [timetable, { default: stations }] = await Promise.all([loadRenfeTimetable(RENFE_LINES), import('../../data/renfe/stations.json')]);
  return { ...timetable, places: Object.fromEntries(stations.map((s) => [renfeRawId(s.id), { name: s.name, coordinates: [s.lon, s.lat] }])) };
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
  const net = await getNetwork();
  return plan(net, from, to, when, { walks: await walksFor(net, from, to), cancelled: cancelledTrainNumbers() }); // the last feed answer, no request: empty when nothing is cached
};

/** Real walking metres from the walk graph tiles. Any failure leaves that part out and plan() estimates it. */
const walksFor = async (net, from, to) => {
  const stopLengths = async (place) => {
    try {
      const near = net.near(place.coordinates, ACCESS_MAX_METRES);
      const metres = await walkLengths(place.coordinates, near.map((n) => net.stops[n.stop].coordinates), ACCESS_PATH_MAX_METRES);
      return new Map(near.flatMap((n, i) => (metres[i] == null ? [] : [[n.stop, metres[i]]])));
    } catch { return new Map(); }
  };
  const direct = async () => {
    try {
      if (getDistance(from.coordinates, to.coordinates) > DIRECT_MAX_METRES) return null;
      const route = await routeWalk(from.coordinates, to.coordinates);
      return route && Math.round(pathLength(route));
    } catch { return null; }
  };
  const [access, egress, walk] = await Promise.all([stopLengths(from), stopLengths(to), direct()]);
  return { access, egress, direct: walk };
};
