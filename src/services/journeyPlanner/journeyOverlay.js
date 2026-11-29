// Pure shape of the Journey Overlay: what to draw and what to frame. No React, no MapLibre.
import gtfs from '../../data/gtfs_expanded.json';
import emt from '../../data/emt_stops.json';
import { lineColor } from '../../utils/lineColor';
import { plannedDeparture } from './journeyShape';
import { routeWalk } from './walkRoute';
import { loadBusShapes, sliceBusShape } from './busShape';
import { sliceMetroTrack, loadLine4Osm } from './metroShape';
import { getDistance } from '../../utils/geoUtils';

export const EMT_RED = '#D62828';
export const WALK_COLOR = '#64748b';
export const DEST_COLOR = '#2563eb';
// Streets only (no footpaths or crossings), so a route can loop far round a plaza or an avenue: past this
// ratio to the straight line the straight dashed line is the better rough guide.
export const WALK_MAX_DETOUR = 2;
const pathM = (pts) => pts.slice(1).reduce((m, p, i) => m + getDistance(pts[i], p), 0);

// A Leg's stopIds are GTFS `stop_id` (properties.stop_id), not the live-arrivals id space.
const metroXY = new Map(gtfs.features.filter((f) => f.geometry.type === 'Point').map((f) => [String(f.properties.stop_id), f.geometry.coordinates]));
const busXY = new Map(emt.map((s) => [String(s.stopCode), s.coordinates]));

/** Stop coordinates of a Ride Leg in travel order; an unknown end falls back to the Leg's own place. */
export const legCoords = (leg) => {
  const index = leg.mode === 'bus' ? busXY : metroXY;
  const last = leg.stopIds.length - 1;
  const pts = leg.stopIds
    .map((id, i) => index.get(String(id)) ?? (i === 0 ? leg.from.coordinates : i === last ? leg.to.coordinates : null))
    .filter(Boolean);
  return pts.length >= 2 ? pts : [leg.from.coordinates, leg.to.coordinates];
};

/** Metro: the chosen departure's Line colour, else the first Line. EMT: red. */
export const legColor = (leg) => (leg.mode === 'bus' ? EMT_RED : lineColor(plannedDeparture(leg)?.line ?? leg.lines[0]));

const modeOf = (place) => (place.kind === 'station' ? 'metro' : place.kind === 'busStop' ? 'bus' : null);

const BELOW_M = 150; // closer than this, the entry label goes below its stop so the two do not overlap
const DEST_MERGE_M = 5;
const samePlace = (a, b) => a.id != null && a.kind === b.kind && String(a.id) === String(b.id);
const dist = (a, b) => getDistance(a.coordinates, b.coordinates);
// Metro: station name. EMT boarding: every line, no name (names blur together). EMT alighting: the full stop name.
// `legIndexes`: the Ride Legs the label concerns, so the placement can favour the current step's labels.
const rideLabel = (i, leg, place, role, signs, { lines = false, name = true } = {}) => ({
  coord: place.coordinates, role, mode: leg.mode, legIndexes: [i], ...(name ? { name: place.name } : {}), ...(lines ? { lines: leg.lines } : {}), signs,
});

/** The labels one Ride Leg owns: its boarding (unless the previous alighting merged it) and its alighting. */
const rideLabels = (legs, i, first) => {
  const leg = legs[i];
  const prev = legs.slice(0, i).findLast((l) => l.type === 'ride');
  const nextIdx = legs.findIndex((l, k) => k > i && l.type === 'ride');
  const next = legs[nextIdx];
  const out = [];
  const bus = leg.mode === 'bus';
  if (!prev || !samePlace(prev.to, leg.from)) {
    const below = prev && dist(prev.to, leg.from) < BELOW_M;
    out.push({ ...rideLabel(i, leg, leg.from, first ? 'board' : 'transfer', ['entry'], { lines: bus, name: !bus }), ...(below ? { below: true } : {}) });
  }
  const dest = legs[legs.length - 1].to;
  if (next) {
    if (samePlace(leg.to, next.from)) {
      const merged = rideLabel(i, leg, leg.to, 'transfer', ['exit', 'entry']);
      out.push({ ...merged, legIndexes: [i, nextIdx], ...(bus ? { lines: next.lines } : {}) });
    } else out.push(rideLabel(i, leg, leg.to, 'alight', ['exit']));
  } else if (samePlace(leg.to, dest) || dist(leg.to, dest) <= DEST_MERGE_M) {
    out.push({ coord: dest.coordinates, role: 'dest', mode: modeOf(dest), legIndexes: [i], name: dest.name, signs: ['exit'] });
  } else out.push({ ...rideLabel(i, leg, leg.to, 'alight', ['exit']), ...(dist(leg.to, dest) < BELOW_M ? { below: true } : {}) });
  return out;
};

/**
 * @param {{journey, view: 'detail'|'trip', step: {legIndex: number, kind: 'walk'|'board'|'ride'}, position?: [number, number]|null}} state
 * @param {{get: (legIndex: number) => Array<[number, number]> | undefined}} shapes resolved street / track coords per Leg
 * @returns {{lines, dots, labels, frame}}
 */
export const buildJourneyOverlay = ({ journey, view, step, position }, shapes) => {
  const { legs } = journey;
  const firstRide = legs.findIndex((l) => l.type === 'ride');
  const out = { lines: [], dots: [], labels: [], frame: [] };
  legs.forEach((leg, i) => {
    if (leg.type === 'walk') {
      out.lines.push({ coords: shapes.get(i) ?? [leg.from.coordinates, leg.to.coordinates], color: WALK_COLOR, dash: true });
      return;
    }
    const color = legColor(leg);
    const coords = legCoords(leg);
    out.lines.push({ coords: shapes.get(i) ?? coords, color, dash: false });
    coords.forEach((coord, k) => out.dots.push({ coord, ring: k === 0 || k === coords.length - 1, color }));
    out.labels.push(...rideLabels(legs, i, i === firstRide));
  });
  const dest = legs[legs.length - 1].to;
  out.dots.push({ coord: dest.coordinates, ring: true, color: DEST_COLOR });
  if (!out.labels.some((l) => l.role === 'dest')) out.labels.push({ coord: dest.coordinates, role: 'dest', mode: modeOf(dest), name: dest.name });

  const leg = legs[step?.legIndex];
  if (view !== 'trip' || !leg) out.frame = out.lines.flatMap((l) => l.coords);
  else if (step.kind === 'walk') out.frame = [position ?? leg.from.coordinates, leg.to.coordinates];
  else if (step.kind === 'board') out.frame = [position ?? leg.from.coordinates, leg.from.coordinates];
  else out.frame = legCoords(leg);
  return out;
};

/** Street / track coords for one Leg, or null (the caller draws stop-to-stop or a straight line). */
export const resolveLegShape = async (leg, { from } = {}) => {
  if (leg.type === 'walk') {
    const start = from ?? leg.from.coordinates;
    const route = await Promise.resolve(routeWalk(start, leg.to.coordinates)).catch(() => null);
    return route && pathM(route) <= WALK_MAX_DETOUR * getDistance(start, leg.to.coordinates) ? route : null;
  }
  const planned = plannedDeparture(leg)?.line;
  // Every line of a leg serves the same stops: the planned one first, then the rest.
  const lines = [...new Set([planned, ...leg.lines].filter(Boolean).map(String))];
  if (leg.mode !== 'bus') {
    try { await loadLine4Osm(); } catch { /* L4 keeps metro_lines.json */ }
    return metroShape(lines, legCoords(leg));
  }
  for (const line of lines) {
    try {
      const slice = sliceBusShape(await loadBusShapes(line), legCoords(leg));
      if (slice) return slice;
    } catch { /* try the next line */ }
  }
  return null;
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
