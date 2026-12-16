// Turns timetable files into the stop and pattern index the router reads (#171).
// Pure: the caller passes loaded data, so tests can inject a small network.
//
//   buildNetwork({ metro, bus, transfers }) where each mode is
//   { calendar, lines: [{ line, patterns, starts }], places: { [stopId]: { name, coordinates } } }
//   (metrobus, optional, also has `shared`: a Set of codes that are the same place as the EMT stop, ADR-0019)
//   and `transfers` (optional) is the walking metres between stops close together, { [keyA]: { [keyB]: metres } },
//   each pair stored once under the smaller key (scripts/build_walk_transfers.mjs).
//
// Stops are keyed by mode + id, because the Metro and EMT id spaces overlap.
import { getDistance } from '../../utils/geoUtils';
import { METROBUS, isMetrobus } from './legMode';

const CELL_DEG = 0.01; // ~0.9-1.1 km: a 3x3 cell sweep covers any radius up to 800 m
const cellOf = ([lng, lat]) => [Math.floor(lng / CELL_DEG), Math.floor(lat / CELL_DEG)];

export const buildNetwork = ({ metro, bus, metrobus, transfers }) => {
  const stops = [];
  const index = new Map();
  const grid = new Map();
  const stopOf = (mode, id, places) => {
    const key = `${mode}:${id}`;
    if (!index.has(key)) {
      const place = places?.[id];
      const stop = { key, mode, id: String(id), name: place?.name ?? String(id), coordinates: place?.coordinates ?? null };
      index.set(key, stops.length);
      stops.push(stop);
      if (stop.coordinates) {
        const [cx, cy] = cellOf(stop.coordinates);
        const cell = `${cx},${cy}`;
        grid.set(cell, [...(grid.get(cell) || []), stops.length - 1]);
      }
    }
    return index.get(key);
  };

  const patterns = [];
  const calendars = {};
  for (const [mode, src] of [['metro', metro], ['bus', bus], [METROBUS, metrobus]]) {
    if (!src) continue;
    calendars[mode] = src.calendar;
    for (const { line, patterns: ps, starts } of src.lines) {
      ps.forEach((p, idx) => patterns.push({
        mode, line: String(line), headsign: p.h, idx, starts,
        stops: p.s.split(' ').map((id) => stopOf(mode, id, src.places)),
        offsets: p.o.split(' ').map(Number),
      }));
    }
  }

  /** Stops within `maxMetres` (straight line) of a coordinate: [{ stop, metres }]. */
  const near = (coordinates, maxMetres) => {
    const [cx, cy] = cellOf(coordinates);
    const out = [];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const stop of grid.get(`${cx + dx},${cy + dy}`) || []) {
          const metres = getDistance(coordinates, stops[stop].coordinates);
          if (metres <= maxMetres) out.push({ stop, metres });
        }
      }
    }
    return out;
  };

  /** A MetroBus stop and its EMT twin: the same code, listed as a Shared Stop (ADR-0019), so changing between them needs no walk. */
  const isSharedPair = (a, b) => {
    const [x, y] = [stops[a], stops[b]];
    const oneEachMode = (x.mode === 'bus' && isMetrobus(y.mode)) || (isMetrobus(x.mode) && y.mode === 'bus');
    return oneEachMode && x.id === y.id && !!metrobus?.shared?.has(x.id);
  };

  /** Walking metres between two stops along the walk graph, or undefined (the caller estimates from the straight line). */
  const transferMetres = (a, b) => {
    if (isSharedPair(a, b)) return 0;
    const [ka, kb] = [stops[a].key, stops[b].key];
    return ka < kb ? transfers?.[ka]?.[kb] : transfers?.[kb]?.[ka];
  };

  return { stops, patterns, calendars, near, transferMetres, isSharedPair, dayRoutes: new Map(), footpaths: new Map() };
};
