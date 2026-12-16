// The route of one bus departure (#192): the line's street shape from the first to the last stop of the pattern the
// Ride Leg rides, with minutes at distances, so a position can be told in metres along the street and in minutes.
// Pure apart from loading data; the estimator (busPosition.js) works on this and never on coordinates.
import emtStops from '../../data/emt_stops.json';
import { loadStopTimetable, loadMetrobusTimetable } from '../stationTimetableData';
import { getMetrobusStops, getMetrobusLineDetail } from '../../data/metrobusData';
import { loadBusShapes, fitShape, cutShape, metreFrame, toMetres, passes } from './busShape';
import { sameTerminus } from './terminusName';
import { matchesDirection } from '../busGps';
import { isMetrobus } from './legMode';

const MAX_OFF_M = 60; // stops to the street, and a GPS fix to the street
const MERGE_M = 50; // two minima this close along the street are one pass, not two

const coordOf = new Map(emtStops.map((s) => [String(s.stopCode), s.coordinates]));
let metrobusCoords = null; // the MetroBus map is built once, on the first MetroBus route
const metrobusCoordOf = () => {
  metrobusCoords ||= getMetrobusStops().then((all) => new Map(all.map((s) => [String(s.stopCode), s.coordinates])))
    .catch((err) => { metrobusCoords = null; throw err; }); // a failed load is retried on the next call
  return metrobusCoords;
};

// Minutes at distances: the first stop of each new minute is an anchor, so the stops that share a minute are spread by
// distance. The last stop adds half a minute when it shares its minute with the one before.
const anchorsOf = (stops) => {
  const anchors = [[stops[0].along, stops[0].min]];
  for (const s of stops.slice(1)) if (s.min > anchors.at(-1)[1]) anchors.push([s.along, s.min]);
  const end = stops.at(-1).along;
  if (anchors.at(-1)[0] < end) anchors.push([end, anchors.at(-1)[1] + 0.5]);
  return anchors;
};

// How far the pattern's start times put it from the wanted departure. shortcut: every service day counts, not only today's (the
// calendar is not passed in), so two days that run different variants at the same minute tie. The variants share the street but not the
// minutes (line 16's three differ by 2 min at stop 257, more further on): a wrong pick moves the anchors, not the drawn route.
const minutesOff = (data, index, boardMin, atMin) => {
  let best = Infinity;
  for (const perPattern of Object.values(data.starts)) {
    let start = 0;
    for (const step of perPattern[index] ?? []) {
      start += step;
      best = Math.min(best, Math.abs(start + boardMin - atMin));
    }
  }
  return best;
};

// Patterns of the departure's direction that run from the board stop to the alight stop: the whole leg in a row first, then
// the nearest start to the departure, then the longest. A stop visited twice gives one candidate per visit.
const candidates = (data, leg, departure) => {
  const ids = leg.stopIds.map(String);
  const out = [];
  data.patterns.forEach((p, index) => {
    if (!sameTerminus(p.h, departure.headsign, data.line)) return;
    const stops = p.s.split(' ');
    const mins = p.o.split(' ').map(Number);
    stops.forEach((id, b) => {
      if (id !== ids[0]) return;
      const whole = ids.every((x, k) => stops[b + k] === x);
      if (!whole && !stops.slice(b + 1).includes(ids.at(-1))) return;
      out.push({ index, stops, mins, b, whole, off: departure.atMin == null ? 0 : minutesOff(data, index, mins[b], departure.atMin) });
    });
  });
  return out.sort((x, y) => Number(y.whole) - Number(x.whole) || x.off - y.off || y.stops.length - x.stops.length);
};

const build = (shapes, line, headsign, { stops, mins, b }, coordsById) => {
  const kept = stops.map((id, k) => ({ id, k, min: mins[k], coord: coordsById.get(id) })).filter((s) => s.coord);
  const board = kept.findIndex((s) => s.k === b); // a stop with no coordinates is left out of the route
  if (board < 0 || kept.length < 2) return null;
  const fit = fitShape(shapes, kept.map((s) => s.coord), MAX_OFF_M);
  if (!fit) return null;
  const first = fit.hits[0];
  const along = fit.hits.map((h) => h.pos - first.pos);
  return {
    line, headsign,
    shape: cutShape(fit.shape, first, fit.hits.at(-1)),
    anchors: anchorsOf(kept.map((s, k) => ({ min: s.min, along: along[k] }))),
    stops: kept.map((s, k) => ({ id: s.id, along: along[k] })),
    boardAlong: along[board],
  };
};

/**
 * The route of `departure` ({ line, headsign, atMin }) along the Ride Leg's boarding stop, or null when no pattern or no
 * street shape fits (the caller then has no bus marker). a MetroBus leg (`leg.network`) reads the MetroBus data instead of EMT's.
 */
export const loadBusRoute = async (leg, departure) => {
  if (!leg?.stopIds?.length || !departure?.line) return null;
  const metrobus = isMetrobus(leg.network);
  const { lines } = await (metrobus ? loadMetrobusTimetable : loadStopTimetable)([departure.line]);
  const data = lines[0];
  const shapes = metrobus ? Object.values((await getMetrobusLineDetail(departure.line))?.shapes ?? {}) : await loadBusShapes(departure.line);
  if (!data || !shapes?.length) return null;
  const coords = metrobus ? await metrobusCoordOf() : coordOf;
  for (const c of candidates(data, leg, departure)) {
    const route = build(shapes, departure.line, departure.headsign, c, coords);
    if (route) return route;
  }
  return null;
};

// Metres of the route's own frame, kept per route so a route stays plain data.
const geometries = new WeakMap();
const geometry = (route) => {
  if (!geometries.has(route)) {
    const frame = metreFrame(route.shape[0][1]);
    geometries.set(route, { frame, ...toMetres(route.shape, frame) });
  }
  return geometries.get(route);
};

/** The [lng, lat] at `along` metres (clamped to the route). */
export const pointAt = (route, along) => {
  const { cum } = geometry(route);
  const d = Math.max(0, Math.min(along, cum.at(-1)));
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < d) i += 1;
  const span = cum[i + 1] - cum[i];
  const t = span ? (d - cum[i]) / span : 0;
  const [a, b] = [route.shape[i], route.shape[i + 1]];
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
};

/** The route between `from` and `to` metres, as a polyline. */
export const slice = (route, from, to) => {
  const { cum } = geometry(route);
  const inside = route.shape.filter((_, i) => cum[i] > from && cum[i] < to);
  return [pointAt(route, from), ...inside, pointAt(route, to)];
};

// Every place along the route within 60 m of the fix, one per pass: a loop or an out-and-back street passes the same spot twice.
const fixCandidates = (route, lonLat) => {
  const { frame, xy, cum } = geometry(route);
  const p = [lonLat[0] * frame.kx, lonLat[1] * frame.ky];
  return passes(xy, cum, p, MAX_OFF_M, MERGE_M).map((h) => ({ along: h.pos, offM: h.dist }));
};

/** GPS rows of this route's direction, as { along, fixTimeMs }: one entry per pass of the street (see fixCandidates). */
export const fixesOnRoute = (route, gps) => gps
  .filter((g) => matchesDirection(g.trayecto, route.headsign, route.line))
  .flatMap((g) => fixCandidates(route, g.lonLat).map((c) => ({ along: c.along, fixTimeMs: g.fixTimeMs })));

// shortcut: almex has no timestamp, so the fix time is our fetch time and a stale position can look fresh; the estimator's 800 m minutes-disagreement check bounds it, upgrade if a timestamp appears.
/** The fix of a MetroBus row (its estimation's own GPS position), as fixesOnRoute gives for EMT: [] when the row has none. */
export const fixesOfRow = (route, row) => (row?.lonLat ? fixCandidates(route, row.lonLat).map((c) => ({ along: c.along, fixTimeMs: row.seenMs })) : []);
