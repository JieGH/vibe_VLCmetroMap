// Turns timetable files into the stop and pattern index the router reads (#171).
// Pure: the caller passes loaded data, so tests can inject a small network.
//
//   buildNetwork({ metro, bus, transfers }) where each mode is
//   { calendar, lines: [{ line, patterns, starts }], places: { [stopId]: { name, coordinates } } }
//   (renfe, optional, also has `numbers` per trip: regional-only trips are dropped, ADR-0022; its places are keyed by the bare stop id)
//   (metrobus, optional, also has `shared`: a Set of codes that are the same place as the EMT stop, ADR-0019)
//   and `transfers` (optional) is the walking metres between stops close together, { [keyA]: { [keyB]: metres } },
//   each pair stored once under the smaller key (scripts/build_walk_transfers.mjs).
//
// Stops are keyed by mode + id, because the Metro and EMT id spaces overlap.
import { getDistance } from '../../utils/geoUtils';
import { METROBUS, RENFE, isMetrobus } from './legMode';
import { isRegionalTrip } from '../renfeBoard';

const CELL_DEG = 0.01; // a cell is at least ~850 m wide (lng at 39.5 N)
const CELL_METRES = 850;
const cellOf = ([lng, lat]) => [Math.floor(lng / CELL_DEG), Math.floor(lat / CELL_DEG)];

export const buildNetwork = ({ metro, bus, metrobus, renfe, transfers }) => {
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

  // A Renfe trip known only by "R" numbers is regional-only: drop it and re-encode the start deltas, as renfeBoardRows skips it.
  const withoutRegional = (starts, numbers) => {
    const kept = { starts: {}, numbers: {} };
    for (const [sid, byPattern] of Object.entries(starts)) {
      kept.starts[sid] = {};
      kept.numbers[sid] = {};
      for (const [idx, deltas] of Object.entries(byPattern)) {
        const [ds, ns] = [[], []];
        let [t, last] = [0, 0];
        deltas.forEach((d, k) => {
          t += d;
          const n = numbers[sid]?.[idx]?.[k];
          if (isRegionalTrip({ number: n })) return;
          ds.push(t - last);
          ns.push(n);
          last = t;
        });
        kept.starts[sid][idx] = ds;
        kept.numbers[sid][idx] = ns;
      }
    }
    return kept;
  };

  const patterns = [];
  const calendars = {};
  for (const [mode, src] of [['metro', metro], ['bus', bus], [METROBUS, metrobus], [RENFE, renfe]]) {
    if (!src) continue;
    calendars[mode] = src.calendar;
    for (const { line, patterns: ps, starts: all, numbers: allNumbers } of src.lines) {
      const { starts, numbers } = allNumbers ? withoutRegional(all, allNumbers) : { starts: all };
      ps.forEach((p, idx) => patterns.push({
        mode, line: String(line), headsign: p.h, idx, starts, numbers,
        stops: p.s.split(' ').map((id) => stopOf(mode, id, src.places)),
        offsets: p.o.split(' ').map(Number),
      }));
    }
  }

  // A Renfe stop whose every trip was dropped above: only regional trains stop there (ADR-0022).
  const ridden = new Set(patterns.filter((p) => Object.values(p.starts).some((byIdx) => byIdx[p.idx]?.length)).flatMap((p) => p.stops));
  const isRegionalOnly = (stop) => stops[stop].mode === RENFE && !ridden.has(stop);

  /** Stops within `maxMetres` (straight line) of a coordinate: [{ stop, metres }]. */
  const near = (coordinates, maxMetres) => {
    const [cx, cy] = cellOf(coordinates);
    const out = [];
    const span = Math.ceil(maxMetres / CELL_METRES); // cells to sweep each way
    for (let dx = -span; dx <= span; dx += 1) {
      for (let dy = -span; dy <= span; dy += 1) {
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

  return { stops, patterns, calendars, near, isRegionalOnly, transferMetres, isSharedPair, dayRoutes: new Map(), footpaths: new Map() };
};
