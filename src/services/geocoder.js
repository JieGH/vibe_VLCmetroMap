// Address search for the journey To field (#177, ADR-0015): CartoCiudad candidates, kept to the Metro, EMT and (flag on) MetroBus network.
import gtfsData from '../data/gtfs_expanded.json';
import { getAllBusStops } from '../data/emtData';
import { getMetrobusStops } from '../data/metrobusData';
import { getDistance } from '../utils/geoUtils';

import renfeStations from '../data/renfe/stations.json';
import { renfeRouteOn } from '../utils/renfeRouteSwitch';

const ENDPOINT = 'https://www.cartociudad.es/geocoder/api/geocoder/candidates';
export const COVERAGE_METRES = 1000;
const FILTERS = ['municipio_filter=Val%C3%A8ncia', 'provincia_filter=Val%C3%A8ncia%2FValencia'];

let networkPoints = null;
const network = () => networkPoints ??= [
  ...gtfsData.features.filter((f) => f.geometry.type === 'Point').map((f) => f.geometry.coordinates),
  ...getAllBusStops().map((s) => s.coordinates),
];

// Renfe stations count only with ?renfeRoute=1 (#239); the line-less ones (Teruel...) have no Cercanias service.
const renfePoints = () => (renfeRouteOn() ? renfeStations.filter((s) => s.lines.length).map((s) => [s.lon, s.lat]) : []);

/** True when [lng, lat] is within COVERAGE_METRES of any Metro station or EMT stop (or Renfe station, with the switch on) (and of `extraPoints`, the MetroBus stops, when given). */
export const nearNetwork = (c, extraPoints = []) => {
  const near = (p) => Math.abs(p[1] - c[1]) < 0.01 && getDistance(p, c) <= COVERAGE_METRES;
  return network().some(near) || renfePoints().some(near) || extraPoints.some(near);
};

const cache = new Map();

/**
 * @returns {Promise<{kind:'pin', name:string, coordinates:[number,number]}[]>} rejects on network error; AbortError when superseded.
 * shortcut: street-only candidates (type callejero, lat 0) are dropped; `find` returns a line geometry, not a point.
 */
export async function searchAddresses(q, { signal } = {}) {
  const key = q.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key);
  // The unfiltered list is national and fills up with other towns' "Calle Colón 10": ask València first, then the province.
  const ask = async (filter) => {
    const res = await fetch(`${ENDPOINT}?q=${encodeURIComponent(q.trim())}&limit=10&${filter}`, { signal });
    if (!res.ok) throw new Error(`geocoder ${res.status}`);
    return res.json();
  };
  // #207: MetroBus counts for the 1 km rule; its stops load in parallel with the geocoder request.
  const [mbStops, ...lists] = await Promise.all([getMetrobusStops(), ...FILTERS.map(ask)]);
  const metrobusPoints = mbStops.map((s) => s.coordinates);
  const seen = new Set();
  const places = lists.flat()
    .filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng) && (i.lat || i.lng) && nearNetwork([i.lng, i.lat], metrobusPoints))
    .filter((i) => !seen.has(i.address) && seen.add(i.address))
    .map((i) => ({ kind: 'pin', name: i.address, coordinates: [i.lng, i.lat] }));
  cache.set(key, places);
  return places;
}
