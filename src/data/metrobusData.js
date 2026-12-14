// MetroBus data (ADR-0018, #194): the snapshot written by `npm run fetch:metrobus`.
// Stops and lines load on demand; per-line detail is split into one chunk per line.

import { getDistance } from '../utils/geoUtils';
import emtStops from './emt_stops.json';

/** One yellow for every line: the API's per-line colours are not used. */
export const METROBUS_COLOR = '#FFCC00';
/** MetroBus and EMT stops with the same code and this close are one place (ADR-0018). */
export const SHARED_STOP_METRES = 50;

const lineLoaders = import.meta.glob('./metrobus/lines/*.json');

/** A stop's identity is its network plus its code: MetroBus 2164 is not EMT 2164. */
export const stopKey = (network, code) => `${network}:${code}`;

/** Set of stop codes that are the same place in both networks: query it with a MetroBus or an EMT code. */
export const findSharedStops = (metrobusStops, emtStopList) => {
  const emtByCode = new Map(emtStopList.map((s) => [String(s.stopCode), s]));
  return new Set(metrobusStops
    .filter((s) => { const e = emtByCode.get(s.stopCode); return e && getDistance(s.coordinates, e.coordinates) <= SHARED_STOP_METRES; })
    .map((s) => s.stopCode));
};

export const getMetrobusStops = async () => (await import('./metrobus/stops.json')).default;

export const getMetrobusLines = async () =>
  (await import('./metrobus/lines.json')).default.map((l) => ({ ...l, color: METROBUS_COLOR }));

/** `{ stops: { 0: [codes], 1: [codes] }, shapes: { 0: [[lng, lat]...], ... } }` for a line id, or null. */
export const getMetrobusLineDetail = async (lineId) => {
  const load = lineLoaders[`./metrobus/lines/${lineId}.json`];
  return load ? (await load()).default : null;
};

let sharedPromise = null;
export const getSharedStops = () => {
  sharedPromise ||= getMetrobusStops().then((mb) => findSharedStops(mb, emtStops));
  return sharedPromise;
};
