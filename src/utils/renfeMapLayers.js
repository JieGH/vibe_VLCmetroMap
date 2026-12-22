import { TRAIN_PATH, TRAIN_VIEWBOX } from './renfeTrainShape';
// Renfe Cercanias tracks and Renfe Stations on the map (#215) (roadmap #212).
// Tracks are casing + fill line layers inserted beneath the Metro lines, so the Variant A look is unchanged.

/** Renfe Cercanias Valencia line colours, read from Renfe's official map (Mapa_Valencia_Cercanias_junio_2025.pdf; badges and tracks agree). */
export const RENFE_COLORS = { C1: '#5EAFE4', C2: '#F8C431', C3: '#813380', C5: '#00934B', C6: '#27317C' };
/** Lines whose badge takes dark text on the official map (the light yellow one). */
export const RENFE_DARK_TEXT_LINES = new Set(['C2']);
/** Cercanias red. */
export const CERCANIAS_RED = '#D93139';
const FALLBACK = '#6b6b6b';

const SHAPES_SOURCE = 'renfe-shapes';
const STATIONS_SOURCE = 'renfe-stations-source';
const SELECTED_LAYER = 'renfe-stations-selected';
const STATION_IMAGE = 'renfe-station';
export const RENFE_STATIONS_LAYER = 'renfe-stations';
export const RENFE_LAYER_IDS = ['renfe-casing', 'renfe-fill', RENFE_STATIONS_LAYER, SELECTED_LAYER];

const colourOf = (line) => RENFE_COLORS[line] || FALLBACK;
/** The badge look of one line: its map colour, with dark text on the light yellow one. */
export const renfeLineStyle = (line) => ({ background: colourOf(line), color: RENFE_DARK_TEXT_LINES.has(line) ? '#1a1a1a' : '#fff' });

// The INV shapes retrace the same track, so only the outbound one is drawn.
export const renfeShapesGeoJSON = (shapes) => ({
  type: 'FeatureCollection',
  features: Object.entries(shapes)
    .filter(([key]) => !key.endsWith('_INV'))
    .map(([key, s]) => ({
      type: 'Feature',
      properties: { id: key, line: s.line, color: colourOf(s.line) },
      geometry: { type: 'LineString', coordinates: s.coords },
    })),
});

export const renfeStationsGeoJSON = (stations) => ({
  type: 'FeatureCollection',
  features: stations.map((st) => ({
    type: 'Feature',
    properties: { id: st.id, name: st.name, lines: st.lines.join(','), color: st.lines.length ? colourOf(st.lines[0]) : CERCANIAS_RED, allTrains: !!st.allTrains },
    geometry: { type: 'Point', coordinates: [st.lon, st.lat] },
  })),
});

// Sorolla (no Cercanias line) appears on the map only while the All-trains switch is on (#268).
export const renfeMapStations = (stations, allTrainsOn) => (allTrainsOn ? stations : stations.filter((st) => st.lines.length || !st.allTrains));

/**
 * The station a tap on a Renfe marker opens, or null. A Regional-only station (no lines) is map-only, except an all-trains
 * station (Joaquin Sorolla, #268) while the All-trains switch is on; its line list is then empty, not [''].
 */
export const renfeTapStation = (props, coordinates, allTrainsOn) => {
  if (!props.lines && !(props.allTrains && allTrainsOn)) return null;
  return { id: props.id, name: props.name, lines: props.lines ? String(props.lines).split(',') : [], allTrains: !!props.allTrains, coordinates };
};

// Our own station glyph (#281): the shared front-view train in Cercanias red on a white rounded square with a thin red edge.
const drawStationImage = () => {
  if (typeof document === 'undefined') return null; // unit tests have no canvas
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const c = canvas.getContext('2d');
  c.fillStyle = CERCANIAS_RED; c.beginPath(); c.roundRect(2, 2, 44, 44, 12); c.fill(); // red edge keeps the white square visible on the light basemap
  c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(5, 5, 38, 38, 9); c.fill();
  const scale = 1.5; // the train fills the square the way the 24-unit shape fills its box
  c.translate((size - TRAIN_VIEWBOX * scale) / 2, (size - TRAIN_VIEWBOX * scale) / 2); c.scale(scale, scale);
  c.fillStyle = CERCANIAS_RED; c.fill(new Path2D(TRAIN_PATH), 'evenodd');
  return c.getImageData(0, 0, size, size);
};

/** Adds the Renfe sources and layers once the style is loaded; calling it again changes nothing. */
export const ensureRenfeLayers = (map, { shapes, stations }) => {
  if (!map || !map.isStyleLoaded() || map.getSource(SHAPES_SOURCE)) return;
  // A Journey hides the network layers (journeyMapLayers.setNetworkHidden); layers added late must not reappear.
  const hidden = Boolean(map.getContainer?.().classList.contains('journey-overlay-on'));
  const add = (layer, before) => map.addLayer(hidden ? { ...layer, layout: { ...layer.layout, visibility: 'none' } } : layer, before);
  // Beneath the Metro lines; with no Metro layer (a bare style) they simply go on top.
  const beneath = map.getLayer('metro-casing') ? 'metro-casing' : undefined;

  map.addSource(SHAPES_SOURCE, { type: 'geojson', data: renfeShapesGeoJSON(shapes) });
  map.addSource(STATIONS_SOURCE, { type: 'geojson', data: renfeStationsGeoJSON(stations) });
  const glyph = map.hasImage(STATION_IMAGE) ? null : drawStationImage();
  if (glyph) map.addImage(STATION_IMAGE, glyph, { pixelRatio: 2 });

  // Opacity and widths are the Metro layers' (metroLayers in MapView.jsx), so Renfe reads as a peer under them.
  const stops = (v) => ['interpolate', ['linear'], ['zoom'], 6, v[0], 8, v[1], 10, v[2], 11.5, v[3], 13, v[4], 15, v[5], 17, v[6], 19, v[7]];
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
  add({ id: 'renfe-casing', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': '#000000', 'line-opacity': 0.15, 'line-width': stops([1.2, 1.8, 2.6, 3.4, 4.6, 6.2, 8.5, 11.0]) } }, beneath);
  add({ id: 'renfe-fill', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.35, 'line-width': stops([0.75, 1.2, 1.8, 2.4, 3.4, 4.8, 6.8, 9.0]) } }, beneath);
  add({ id: RENFE_STATIONS_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: 10,
    layout: { 'icon-image': STATION_IMAGE, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.45, 14, 0.7, 17, 0.95], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  // The tapped station gets a ring in its line colour.
  add({ id: SELECTED_LAYER, type: 'circle', source: STATIONS_SOURCE, minzoom: 10, filter: ['==', ['get', 'id'], ''],
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] } });
};

/** Rings the selected Renfe Station (null clears it). */
export const setRenfeSelected = (map, id) => {
  if (map?.getLayer(SELECTED_LAYER)) map.setFilter(SELECTED_LAYER, ['==', ['get', 'id'], id || '']);
};
