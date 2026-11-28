// Address search for the journey To field (#177, ADR-0015): CartoCiudad candidates, kept to the Metro and EMT network.
import gtfsData from '../data/gtfs_expanded.json';
import { getAllBusStops } from '../data/emtData';
import { getDistance } from '../utils/geoUtils';

const ENDPOINT = 'https://www.cartociudad.es/geocoder/api/geocoder/candidates';
export const COVERAGE_METRES = 1000;
const FILTERS = ['municipio_filter=Val%C3%A8ncia', 'provincia_filter=Val%C3%A8ncia%2FValencia'];

let networkPoints = null;
const network = () => networkPoints ??= [
  ...gtfsData.features.filter((f) => f.geometry.type === 'Point').map((f) => f.geometry.coordinates),
  ...getAllBusStops().map((s) => s.coordinates),
];

/** True when [lng, lat] is within COVERAGE_METRES of any Metro station or EMT stop. */
export const nearNetwork = (c) => network().some((p) => Math.abs(p[1] - c[1]) < 0.01 && getDistance(p, c) <= COVERAGE_METRES);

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
  const lists = await Promise.all(FILTERS.map(ask));
  const seen = new Set();
  const places = lists.flat()
    .filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng) && (i.lat || i.lng) && nearNetwork([i.lng, i.lat]))
    .filter((i) => !seen.has(i.address) && seen.add(i.address))
    .map((i) => ({ kind: 'pin', name: i.address, coordinates: [i.lng, i.lat] }));
  cache.set(key, places);
  return places;
}
