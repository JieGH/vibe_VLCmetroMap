// Metro Ride Legs on the real Track Geometry (#178): cut a Line's polyline between the board and
// alight Stations. Pure; the caller falls back to stop-to-stop lines when this returns null.
import metroData from '../../data/metro_lines.json';
import returnTracks from '../../data/return_tracks.json';
import { sliceBusShape } from './busShape';

const MAX_OFF_TRACK_M = 60;

// L4's OSM alignment is fetched (209 KB, public/), as MapView does; until it lands L4 uses metro_lines.json.
let line4Osm = null;
export const setLine4Osm = (geojson) => { line4Osm = geojson?.features?.map((f) => f.geometry.coordinates) ?? null; };
let line4Load = null; // one fetch at a time and none once loaded; a failed or hung (8 s) one is forgotten so the next Leg retries
export const loadLine4Osm = () => {
  if (line4Osm) return Promise.resolve();
  line4Load ??= fetch('/line4_osm.geojson', { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then(setLine4Osm).catch(() => {}).then(() => { line4Load = null; });
  return line4Load;
};

const tracksOf = (line) => {
  const id = String(line);
  const main = metroData.features.filter((f) => f.geometry.type === 'LineString' && String(f.properties.line) === id).map((f) => f.geometry.coordinates);
  const back = returnTracks.lines?.[id]?.coordinates; // ADR-0007: the way back along a one-way section
  const tracks = [...(id === '4' && line4Osm ? line4Osm : main), ...(back ? [back] : [])];
  return [...tracks, ...tracks.map((t) => [...t].reverse())]; // either direction of travel
};

/**
 * Track slice from the board stop's projection to the alight stop's, `stopCoords` being [lng, lat]
 * board to alight. null when any stop is more than 60 m off every track of the Line in travel order
 * (an Off-Track Station, ADR-0002, fails this by itself). A one-way section fits only the track of
 * its own direction, so the Return Track is picked there without being told the direction.
 */
export const sliceMetroTrack = (lineId, stopCoords) => sliceBusShape(tracksOf(lineId), stopCoords, MAX_OFF_TRACK_M);
