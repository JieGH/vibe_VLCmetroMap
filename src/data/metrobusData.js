// MetroBus data (ADR-0018, #194): the snapshot written by `npm run fetch:metrobus`.
// Stops and lines load on demand; per-line detail is split into one chunk per line.

import { getDistance } from '../utils/geoUtils';
import emtStops from './emt_stops.json';

import { METROBUS_COLOR } from '../utils/metrobusColor';

export { METROBUS_COLOR };
/** MetroBus and EMT stops with the same code and this close are one place (ADR-0018). */
export const SHARED_STOP_METRES = 50;

const lineLoaders = import.meta.glob('./metrobus/lines/*.json');

/** A stop's identity is its network plus its code (ADR-0018 decision 7). */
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

/** The road shapes (one per direction) of a line by its public name ("161"); the files are named by the operator's route id. */
export const getMetrobusShapes = async (shortName) => {
  const meta = (await getMetrobusLines()).find((l) => l.shortName === shortName);
  return Object.values((meta && (await getMetrobusLineDetail(meta.id))?.shapes) ?? {});
};

let sharedPromise = null;
export const getSharedStops = () => {
  sharedPromise ||= getMetrobusStops().then((mb) => findSharedStops(mb, emtStops))
    .catch((err) => { sharedPromise = null; throw err; }); // a failed load is retried on the next call
  return sharedPromise;
};

/**
 * Splits MetroBus stops for the map (#196): `only` are drawn as MetroBus markers (they carry `network`),
 * `sharedLines` maps a Shared Stop code to its MetroBus lines so the EMT marker can show both.
 */
export const splitMetrobusStops = (metrobusStops, shared) => {
  const only = [];
  const sharedLines = new Map();
  metrobusStops.forEach((s) => {
    if (shared.has(s.stopCode)) sharedLines.set(s.stopCode, s.lines || []);
    else only.push({ ...s, network: 'metrobus' });
  });
  return { only, sharedLines };
};

/**
 * One stop list for search, spawns and feeders (#199): EMT stops (a Shared Stop carries `metrobusLines`)
 * plus the MetroBus-only stops, so every place appears once. Without MetroBus data it is the EMT list itself.
 */
export const mergeMetrobusStops = (emtList, split) => (split
  ? [...emtList.map((s) => (split.sharedLines.has(s.stopCode) ? { ...s, metrobusLines: split.sharedLines.get(s.stopCode) } : s)), ...split.only]
  : emtList);

/** MetroBus lines in the shape of the search bar's bus lines; `network` tells them from EMT lines. */
export const metrobusSearchLines = (lines) => lines.map((l) => ({
  id: l.shortName, number: l.shortName, name: l.longName, type: 'bus', network: 'metrobus', color: l.color || METROBUS_COLOR,
}));
