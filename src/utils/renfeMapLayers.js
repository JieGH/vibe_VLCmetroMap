// Renfe Cercanias tracks and Renfe Stations on the map (#215), behind ?renfe=1 (roadmap #212, decision 6).
// Tracks are casing + fill line layers inserted beneath the Metro lines, so the Variant A look is unchanged.

/** Renfe Cercanias Valencia line colours, from the Spanish Wikipedia article "Cercanías Valencia" (not checked against Renfe's own map). */
export const RENFE_COLORS = { C1: '#69B3E7', C2: '#FFC72C', C3: '#BB29BB', C5: '#009739', C6: '#0032A0' };
const FALLBACK = '#6b6b6b';

const SHAPES_SOURCE = 'renfe-shapes';
const STATIONS_SOURCE = 'renfe-stations-source';
const SELECTED_LAYER = 'renfe-stations-selected';
const trainImage = (colour) => `renfe-train-${colour}`;
export const RENFE_STATIONS_LAYER = 'renfe-stations';
export const RENFE_LAYER_IDS = ['renfe-casing', 'renfe-fill', RENFE_STATIONS_LAYER, SELECTED_LAYER];

/** The switch: only the URL parameter, so a plain visit never loads the Renfe data. */
export const renfeOn = (search = globalThis.location?.search ?? '') => new URLSearchParams(search).get('renfe') === '1';

const colourOf = (line) => RENFE_COLORS[line] || FALLBACK;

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
    properties: { id: st.id, name: st.name, lines: st.lines.join(','), color: colourOf(st.lines[0]) },
    geometry: { type: 'Point', coordinates: [st.lon, st.lat] },
  })),
});

// Our own train glyph (no Renfe logo): a white disc with a small train in the line colour, one image per colour.
const drawTrainImage = (colour) => {
  if (typeof document === 'undefined') return null; // unit tests have no canvas
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const c = canvas.getContext('2d');
  c.fillStyle = '#ffffff'; c.beginPath(); c.arc(24, 24, 22, 0, Math.PI * 2); c.fill();
  c.strokeStyle = colour; c.lineWidth = 3; c.stroke();
  c.fillStyle = colour;
  c.beginPath(); c.roundRect(14, 12, 20, 20, 5); c.fill(); // body
  c.fillStyle = '#ffffff'; c.fillRect(17, 16, 14, 7); // window
  c.fillStyle = colour;
  c.beginPath(); c.arc(19, 28, 1.8, 0, Math.PI * 2); c.arc(29, 28, 1.8, 0, Math.PI * 2); c.fill(); // lights
  c.fillRect(15, 34, 4, 3); c.fillRect(29, 34, 4, 3); // wheels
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
  [...new Set([...Object.values(RENFE_COLORS), FALLBACK])].forEach((colour) => {
    const glyph = map.hasImage(trainImage(colour)) ? null : drawTrainImage(colour);
    if (glyph) map.addImage(trainImage(colour), glyph, { pixelRatio: 2 });
  });

  // Opacity and widths are the Metro layers' (metroLayers in MapView.jsx), so Renfe reads as a peer under them.
  const stops = (v) => ['interpolate', ['linear'], ['zoom'], 6, v[0], 8, v[1], 10, v[2], 11.5, v[3], 13, v[4], 15, v[5], 17, v[6], 19, v[7]];
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
  add({ id: 'renfe-casing', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': '#000000', 'line-opacity': 0.15, 'line-width': stops([1.2, 1.8, 2.6, 3.4, 4.6, 6.2, 8.5, 11.0]) } }, beneath);
  add({ id: 'renfe-fill', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.35, 'line-width': stops([0.75, 1.2, 1.8, 2.4, 3.4, 4.8, 6.8, 9.0]) } }, beneath);
  add({ id: RENFE_STATIONS_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: 10,
    layout: { 'icon-image': ['concat', 'renfe-train-', ['get', 'color']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.45, 14, 0.7, 17, 0.95], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  // The tapped station gets a ring in its line colour.
  add({ id: SELECTED_LAYER, type: 'circle', source: STATIONS_SOURCE, minzoom: 10, filter: ['==', ['get', 'id'], ''],
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] } });
};

/** Rings the selected Renfe Station (null clears it). */
export const setRenfeSelected = (map, id) => {
  if (map?.getLayer(SELECTED_LAYER)) map.setFilter(SELECTED_LAYER, ['==', ['get', 'id'], id || '']);
};
