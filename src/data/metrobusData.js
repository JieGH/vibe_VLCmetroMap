// MetroBus data (ADR-0018, #194): the snapshot written by `npm run fetch:metrobus`.
// Loaded lazily, like the EMT shapes, so it stays out of the first load.

import { getDistance } from '../utils/geoUtils';

/** One yellow for every line: the API's per-line colours are not used. */
export const METROBUS_COLOR = '#FFCC00';
/** MetroBus and EMT stops with the same code and this close are one place (ADR-0018). */
export const SHARED_STOP_METRES = 50;

const lineLoaders = import.meta.glob('./metrobus/lines/*.json');

/** A stop's identity is its network plus its code: MetroBus 2164 is not EMT 2164. */
export const stopKey = (network, code) => `${network}:${code}`;

// Same code and 5 m apart in the data, yet different places by name (research: Ctra del Riu 552 vs Càmping València Saler).
// Names differ too much elsewhere to compare, so the exception is listed by hand.
const NOT_SHARED_CODES = new Set(['2164']);

/** Map of MetroBus stop code -> EMT stop code for stops that are the same place. */
export const findSharedStops = (metrobusStops, emtStops) => {
  const emtByCode = new Map(emtStops.map((s) => [String(s.stopCode), s]));
  const shared = new Map();
  metrobusStops.forEach((s) => {
    const e = emtByCode.get(s.stopCode);
    if (e && !NOT_SHARED_CODES.has(s.stopCode) && getDistance(s.coordinates, e.coordinates) <= SHARED_STOP_METRES) shared.set(s.stopCode, e.stopCode);
  });
  return shared;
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
  sharedPromise ||= Promise.all([getMetrobusStops(), import('./emt_stops.json')]).then(([mb, emt]) =>
    findSharedStops(mb, emt.default));
  return sharedPromise;
};
