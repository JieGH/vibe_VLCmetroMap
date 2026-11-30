// Named GPS scenarios (DEV and tests only). Origins and destinations come from the data files by name, never by id.
// Shared by journeySim.test.jsx and the browser emulator (browser.js).
import gtfs from '../../data/gtfs_expanded.json';
import emt from '../../data/emt_stops.json';
import { firstRide } from '../../services/journeyPlanner/journeyShape';
import { moveBy, trackFromJourney } from './track';

const STATIONS = gtfs.features.filter((f) => f.geometry.type === 'Point' && f.properties.stop_id != null);

/** A Place for a Metro station or an EMT stop found by name. */
export const placeByName = ({ kind, name }) => {
  if (kind === 'busStop') {
    const s = emt.find((x) => x.stopName === name);
    return { kind, id: s.stopCode, name, coordinates: s.coordinates };
  }
  const f = STATIONS.find((x) => x.properties.name === name);
  return { kind: 'station', id: f.properties.stop_id, name, coordinates: f.geometry.coordinates };
};

const coordsOf = (kind, name) => placeByName({ kind, name }).coordinates;
const SANTS = { name: 'Sants Just i Pastor 103', coordinates: [-0.3437, 39.4676] }; // a street address, as in planJourney.real.test.js
const COLON = { kind: 'station', name: 'Colón' };
const SAT_18 = '2026-11-28T18:00';

/**
 * @typedef {object} Scenario
 * @property {string} name
 * @property {string} title
 * @property {{name: string, coordinates: [number, number]}} from
 * @property {{kind: 'station'|'busStop', name: string}} to
 * @property {string} at Local time, 'YYYY-MM-DDTHH:MM'.
 * @property {'metro'|'bus'|number|{mode: string, line?: string, transfers?: number}} pick Which Journey of the plan.
 * @property {object} [opts] trackFromJourney options.
 * @property {number} [choose] Index of the departure the user picks on the first Ride Leg before GO.
 * @property {[number, number][]} [slips] Live delay: [minutes after the plan time, minutes late] pairs, last one in force.
 */
/** @type {Scenario[]} */
export const SCENARIOS = [
  { name: 'metro-happy', title: 'Metro 5/7 via Ayora, normal pace', from: SANTS, to: COLON, at: SAT_18, pick: 'metro' },
  { name: 'bus-happy', title: 'Bus 32, normal pace', from: SANTS, to: COLON, at: SAT_18, pick: { mode: 'bus', line: '32', transfers: 0 } },
  { name: 'slow-walker', title: 'Walks at 0.8 m/s from 400 m away, misses the planned Metro', from: { name: '400 m from Ayora', coordinates: moveBy(coordsOf('station', 'Ayora'), 0, 400) }, to: COLON, at: SAT_18, pick: 'metro', opts: { paceMps: 0.8 } },
  { name: 'late-start', title: 'Leaves 6 min late', from: SANTS, to: COLON, at: SAT_18, pick: 'metro', opts: { startDelayMin: 6 } },
  { name: 'choose-later-bus', title: 'Chooses the second bus 32 departure before GO', from: SANTS, to: COLON, at: SAT_18, pick: { mode: 'bus', line: '32', transfers: 0 }, choose: 1 },
  { name: 'live-delay', title: 'Live Metro slips +2 min while you wait, then +6', from: SANTS, to: COLON, at: SAT_18, pick: 'metro', slips: [[9, 2], [13, 6]] },
  { name: 'gps-loss', title: 'No fixes for 3 min mid-walk', from: { name: '400 m from Ayora', coordinates: moveBy(coordsOf('station', 'Ayora'), 0, 400) }, to: COLON, at: SAT_18, pick: 'metro', opts: { gapMin: [[1084, 1087]] } },
  { name: 'jitter', title: '25 m noise, 40 m accuracy', from: SANTS, to: COLON, at: SAT_18, pick: 'metro', opts: { jitterM: 25, accuracyM: 40 } },
  { name: 'wrong-way', title: 'Walks away from the stop for 3 min first', from: { name: '300 m from Ayora', coordinates: moveBy(coordsOf('station', 'Ayora'), 0, 300) }, to: COLON, at: SAT_18, pick: 'metro', opts: { wrongWayMin: 3 } },
  { name: 'transfer', title: 'Metro 7 then Metro 1 (one Transfer)', from: SANTS, to: { kind: 'station', name: 'Alginet' }, at: SAT_18, pick: { mode: 'metro', transfers: 1 } },
  { name: 'no-service', title: '03:00, nothing runs', from: SANTS, to: COLON, at: '2026-11-28T03:00', pick: 0 },
  { name: 'walk-only', title: 'Destination within walking reach', from: { name: 'Next to Colón', coordinates: moveBy(coordsOf('station', 'Colón'), 120, 0) }, to: COLON, at: SAT_18, pick: 0 },
];

export const pickJourney = (plan, pick) => {
  if (typeof pick === 'number') return plan.journeys[pick];
  const want = typeof pick === 'string' ? { mode: pick } : pick;
  return plan.journeys.find((j) => {
    const r = firstRide(j);
    return r && r.mode === want.mode && (!want.line || r.lines.includes(want.line)) && (want.transfers == null || j.transfers === want.transfers);
  });
};

/** The track the scenario's user follows through `journey`. */
export const trackFor = (scn, journey, stopCoords) => {
  const ride = firstRide(journey);
  let boardMin = scn.choose != null && ride ? ride.departures[scn.choose]?.atMin : undefined;
  if (scn.slips && ride) boardMin = ride.departMin + scn.slips.at(-1)[1]; // the train leaves late, the user waits for it
  return trackFromJourney(journey, { ...scn.opts, boardMin, stopCoords });
};

/**
 * Scripted live Arrivals for the first boarding stop of `journey`: its departures, each `late` minutes late.
 * `late` follows the scenario's slips by minutes since the plan time. Matches the signature of fetchLegArrivals' DEV hook.
 * @returns {(leg: object, toMin: (ms: number) => number) => {atMin: number, line: string, headsign: string, seenMs: number}[]}
 */
export const liveFor = (scn, journey, planMin) => {
  const ride = firstRide(journey);
  return (leg, toMin) => {
    if (!scn.slips || leg.mode !== ride.mode || leg.from.id !== ride.from.id) return [];
    const since = toMin(Date.now()) - planMin;
    const late = scn.slips.filter(([after]) => since >= after).at(-1)?.[1] ?? 0;
    return ride.departures.map((d) => ({ atMin: d.atMin + late, line: d.line, headsign: d.headsign, seenMs: Date.now() })); // seenMs: the bus marker reads the age of a live row
  };
};
