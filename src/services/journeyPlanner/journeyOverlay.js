// Pure shape of the Journey Overlay: what to draw and what to frame. No React, no MapLibre.
import gtfs from '../../data/gtfs_expanded.json';
import emt from '../../data/emt_stops.json';
import { lineColor } from '../../utils/lineColor';
import { plannedDeparture } from './journeyShape';
import { isBusLeg, isMetrobus, isRenfe, networkOf } from './legMode';
import { routeWalk } from './walkRoute';
import { loadBusShapes, sliceBusShape, fitShape, cutShape, trackOf } from './busShape';
import { sliceMetroTrack, loadLine4Osm } from './metroShape';
import { getDistance } from '../../utils/geoUtils';
import { METROBUS_COLOR } from '../../utils/metrobusColor';
import { RENFE_COLORS } from '../../utils/renfeMapLayers';
import { renfeRawId } from '../../utils/renfeTrainNumber';
import renfeStations from '../../data/renfe/stations.json';
import { getMetrobusShapes, getMetrobusStops } from '../../data/metrobusData';

export const EMT_RED = '#D62828';
export const WALK_COLOR = '#61718a'; // 3:1 on the light map's grey land and its parks (#537)
/** What the map draws a walk line in: on the dark map WALK_COLOR is 1.90:1 on the main streets (#458). */
export const walkColor = (dark) => (dark ? '#94a3b8' : WALK_COLOR);
export const DEST_COLOR = '#2563eb';

// A Leg's stopIds are GTFS `stop_id` (properties.stop_id), not the live-arrivals id space.
const metroXY = new Map(gtfs.features.filter((f) => f.geometry.type === 'Point').map((f) => [String(f.properties.stop_id), f.geometry.coordinates]));
const busXY = new Map(emt.map((s) => [String(s.stopCode), s.coordinates]));
// A Renfe leg's stopIds are the bare 5 digits.
const renfeXY = new Map(renfeStations.map((s) => [renfeRawId(s.id), [s.lon, s.lat]]));
const renfeTracks = new Map(); // by line and stopIds, filled by renfeShape (resolveLegShape, warmRenfeTrack): shapes.json is a lazy chunk, legStopXY stays sync
const renfeLine = (leg) => (leg.departures && plannedDeparture(leg)?.line) ?? leg.lines?.[0]; // the planned line, the one whose shape is cut
export const renfeKey = (leg) => `${renfeLine(leg)}|${leg.stopIds.join()}`;
const metrobusXY = new Map(); // filled by resolveLegShape: the MetroBus snapshot is a lazy chunk, legStopXY stays sync

/** Coordinates per stop of a Ride Leg, index-aligned with leg.stopIds; null for an unknown stop (an unknown end falls back to the Leg's own place). */
export const legStopXY = (leg) => {
  const index = leg.mode === 'bus' ? busXY : isRenfe(leg.mode) ? renfeXY : networkOf(leg) ? metrobusXY : metroXY;
  const last = leg.stopIds.length - 1;
  const xy = leg.stopIds.map((id, i) => index.get(String(id)) ?? (i === 0 ? leg.from.coordinates : i === last ? leg.to.coordinates : null));
  const track = isRenfe(leg.mode) && renfeTracks.get(renfeKey(leg));
  return track ? Object.assign(xy, { track }) : xy; // `track`: the shapes.json vertices with their fractional stop index, for tripDot's projections
};

/** Stop coordinates of a Ride Leg in travel order; unknown stops are dropped (use legStopXY to keep indices). */
export const legCoords = (leg) => {
  const pts = legStopXY(leg).filter(Boolean);
  return pts.length >= 2 ? pts : [leg.from.coordinates, leg.to.coordinates];
};

// shortcut: an unknown line shows C1 blue, add its colour to RENFE_COLORS when Renfe adds a line; the test over stations.json keeps that from happening silently.
export const renfeColor = (leg) => RENFE_COLORS[plannedDeparture(leg)?.line ?? leg.lines[0]] ?? RENFE_COLORS.C1;
/** Metro: the chosen departure's Line colour, else the first Line. EMT: red. MetroBus: yellow. Renfe: its official line colour. */
export const legColor = (leg) => (isRenfe(leg.mode) ? renfeColor(leg) : networkOf(leg) ? METROBUS_COLOR : leg.mode === 'bus' ? EMT_RED : lineColor(plannedDeparture(leg)?.line ?? leg.lines[0]));

const DEST_MERGE_M = 5; // a last alighting this close to the Destination is the Destination
const MAX_BADGES = 3;
const samePlace = (a, b) => a.id != null && a.kind === b.kind && String(a.id) === String(b.id);
const dist = (a, b) => getDistance(a.coordinates, b.coordinates);
// EMT stop names read "Street - Cross street": the text before " - " is enough, Metro names stay whole.
const shortName = (leg) => (isBusLeg(leg) ? leg.to.name.split(' - ')[0] : leg.to.name);

/** The point half way along a path, by length. */
export const pathMidpoint = (path) => {
  const d = path.slice(1).map((p, i) => getDistance(path[i], p));
  const half = d.reduce((a, b) => a + b, 0) / 2;
  let run = 0;
  for (let i = 0; i < d.length; i += 1) {
    if (run + d[i] >= half) {
      const k = (half - run) / (d[i] || 1);
      return path[i].map((v, j) => v + (path[i + 1][j] - v) * k);
    }
    run += d[i];
  }
  return path[0];
};

/**
 * @param {{journey, view: 'detail'|'trip', step: {legIndex: number, kind: 'walk'|'board'|'ride'}, position?: [number, number]|null}} state
 * @param {{get: (legIndex: number) => Array<[number, number]> | undefined}} shapes resolved street / track coords per Leg
 * @returns {{lines, dots, frame, stops, badges, names, dest}} `stops`: every entry and exit sign in travel order; `badges`: the lines of each Ride
 *   Leg for its mid point; `names`: the short get-off names (not the Destination); `dest`: the Destination pill
 */
export const buildJourneyOverlay = ({ journey, view, step, position }, shapes) => {
  const { legs } = journey;
  const out = { lines: [], dots: [], stops: [], badges: [], names: [], dest: null, frame: [] };
  const destPlace = legs[legs.length - 1].to;
  const done = new Set(); // On trip: a Walk Leg already walked is not drawn (no step: arrived)
  legs.forEach((leg, i) => {
    if (leg.type === 'walk') {
      const line = { coords: shapes.get(i) ?? [leg.from.coordinates, leg.to.coordinates], color: WALK_COLOR, dash: true };
      out.lines.push(line);
      if (view === 'trip' && (!step || i < step.legIndex)) done.add(line);
      return;
    }
    const color = legColor(leg);
    const coords = legCoords(leg);
    out.lines.push({ coords: shapes.get(i) ?? coords, color, dash: false });
    coords.forEach((coord, k) => out.dots.push({ coord, ring: k === 0 || k === coords.length - 1, color }));
    const path = shapes.get(i) ?? coords;
    const planned = plannedDeparture(leg)?.line;
    out.stops.push({ coord: leg.from.coordinates, sign: 'entry', legIndex: i, mode: leg.mode }, { coord: leg.to.coordinates, sign: 'exit', legIndex: i, mode: leg.mode });
    out.badges.push({ coord: pathMidpoint(path), path, entry: leg.from.coordinates, lines: [...new Set([planned, ...leg.lines].filter(Boolean).map(String))].slice(0, MAX_BADGES), mode: leg.mode, legIndex: i });
    if (!samePlace(leg.to, destPlace) && dist(leg.to, destPlace) > DEST_MERGE_M) out.names.push({ coord: leg.to.coordinates, name: shortName(leg), legIndex: i, mode: leg.mode });
  });
  out.dots.push({ coord: destPlace.coordinates, ring: true, color: DEST_COLOR });
  out.dest = { coord: destPlace.coordinates, name: destPlace.name };
  // Two stops that shorten to the same text keep their full names.
  const texts = out.names.map((n) => n.name);
  out.names.forEach((n) => { const leg = legs[n.legIndex]; if (isBusLeg(leg) && texts.filter((t) => t === n.name).length > 1) n.name = leg.to.name; });

  const leg = legs[step?.legIndex];
  if (view !== 'trip' || !leg) out.frame = out.lines.flatMap((l) => l.coords);
  else if (step.kind === 'walk') out.frame = [position ?? leg.from.coordinates, leg.to.coordinates];
  else if (step.kind === 'board') out.frame = [position ?? leg.from.coordinates, leg.from.coordinates];
  else out.frame = legCoords(leg);
  out.lines = out.lines.filter((l) => !done.has(l)); // after the frame: it still spans the whole Journey when arrived
  return out;
};

const loadMetrobusStops = async () => {
  if (metrobusXY.size) return;
  try { (await getMetrobusStops()).forEach((s) => metrobusXY.set(String(s.stopCode), s.coordinates)); } catch { /* legStopXY falls back to the Leg's ends */ }
};
// The snapshot shapes of a MetroBus line (one per direction) feed the same cutting code as EMT's GTFS shapes.
const shapesOf = async (leg, line) => (isMetrobus(networkOf(leg)) ? await getMetrobusShapes(line) : loadBusShapes(line));

/** Street / track coords for one Leg, or null (the caller draws stop-to-stop or a straight line). */
export const resolveLegShape = async (leg, { from } = {}) => {
  if (leg.type === 'walk') {
    const start = from ?? leg.from.coordinates;
    return Promise.resolve(routeWalk(start, leg.to.coordinates)).catch(() => null); // routeWalk drops big detours itself
  }
  const planned = plannedDeparture(leg)?.line;
  // Every line of a leg serves the same stops: the planned one first, then the rest.
  const lines = [...new Set([planned, ...leg.lines].filter(Boolean).map(String))];
  if (isRenfe(leg.mode)) return renfeShape(leg);
  if (networkOf(leg)) await loadMetrobusStops();
  if (!isBusLeg(leg)) {
    if (lines.includes('4')) { try { await loadLine4Osm(); } catch { /* L4 keeps metro_lines.json */ } } // only L4 uses the OSM track
    return metroShape(lines, legCoords(leg));
  }
  for (const line of lines) {
    try {
      const slice = sliceBusShape(await shapesOf(leg, line), legCoords(leg));
      if (slice) return slice;
    } catch { /* try the next line */ }
  }
  return null;
};

// Valencia Nord sits 70 m (C1) to 220 m (C6) from its shape's end, so the bus 40 m tolerance would drop it.
const RENFE_MAX_OFF_SHAPE_M = 250;
// 40 is Renfe's Valencia network id in the feed; one shape per direction (outward, then `_INV`).
export const renfeShapeKeys = (line) => [`40_${line}`, `40_${line}_INV`];
// fitShape picks the direction that runs board to alight. Only the planned line: another line's track may not match the leg.
const renfeShape = async (leg) => {
  const key = renfeKey(leg);
  const xy = legStopXY(leg);
  const stopIndexes = xy.flatMap((c, i) => (c ? [i] : [])); // the track's stop indices are leg.stopIds', not the known stops'
  try {
    const shapes = (await import('../../data/renfe/shapes.json')).default;
    const fit = fitShape(renfeShapeKeys(renfeLine(leg)).map((k) => shapes[k]).filter(Boolean).map((s) => s.coords), stopIndexes.map((i) => xy[i]), RENFE_MAX_OFF_SHAPE_M);
    if (!fit) { renfeTracks.delete(key); return null; }
    renfeTracks.set(key, trackOf(fit, stopIndexes));
    return cutShape(fit.shape, fit.hits[0], fit.hits.at(-1));
  } catch { renfeTracks.delete(key); return null; } // chunk failed to load: stop-to-stop
};

const sliceAny = (lines, coords) => lines.reduce((hit, line) => hit ?? sliceMetroTrack(line, coords), null);

/**
 * The whole Ride Leg on one Line's track; else station by station, so only a section with no track (an
 * Off-Track Station, ADR-0002) is drawn straight and the rest still follows the rails. null when no section fits.
 */
const metroShape = (lines, coords) => {
  const whole = sliceAny(lines, coords);
  if (whole) return whole;
  let onTrack = false;
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const seg = sliceAny(lines, [coords[i - 1], coords[i]]);
    onTrack ||= Boolean(seg);
    out.push(...(seg ? seg.slice(1) : [coords[i]]));
  }
  return onTrack ? out : null;
};

/** Loads the shapes.json track of a Renfe Ride Leg into legStopXY (the trip does not wait for the map's resolveLegShape). */
export const warmRenfeTrack = async (leg) => { if (isRenfe(leg.mode) && !renfeTracks.has(renfeKey(leg))) await renfeShape(leg); };
