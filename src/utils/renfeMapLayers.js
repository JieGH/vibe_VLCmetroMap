// Renfe Cercanias tracks and Renfe Stations on the map (#215) (roadmap #212).
// Tracks are casing + fill line layers inserted beneath the Metro lines, so the Variant A look is unchanged.
import { TRAIN_PATH, TRAIN_VIEWBOX } from './renfeTrainShape';
import { adifBadge } from './adifOperator';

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
export const RENFE_OPERATORS_LAYER = 'renfe-operators';
const OPERATORS_SELECTED_LAYER = 'renfe-operators-selected';
export const RENFE_STATIONS_HS_LAYER = 'renfe-stations-hs';
export const RENFE_LAYER_IDS = ['renfe-casing', 'renfe-fill', RENFE_STATIONS_LAYER, RENFE_STATIONS_HS_LAYER, SELECTED_LAYER, RENFE_OPERATORS_LAYER, OPERATORS_SELECTED_LAYER];
/** From this zoom a high-speed station shows its operator block (#282) instead of the train icon; owner: only well zoomed in, not below 16.5. */
export const OPERATOR_BLOCK_ZOOM = 16.5;
const OPERATORS = ['Renfe', 'Iryo', 'Ouigo'];
const operatorImageId = (dark) => `renfe-operators-${dark ? 'dark' : 'light'}`;
const OPERATOR_RING_IMAGE = 'renfe-operators-ring';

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
    properties: { id: st.id, name: st.name, lines: st.lines.join(','), color: st.lines.length ? colourOf(st.lines[0]) : CERCANIAS_RED, allTrains: !!st.allTrains, highSpeed: isHighSpeed(st) },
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
  const scale = 1.5; // 36 of 48 px, the same share as in RenfeMark
  c.translate((size - TRAIN_VIEWBOX * scale) / 2, (size - TRAIN_VIEWBOX * scale) / 2); c.scale(scale, scale);
  c.fillStyle = CERCANIAS_RED; c.fill(new Path2D(TRAIN_PATH), 'evenodd');
  return c.getImageData(0, 0, size, size);
};

// The operator block (#282): Renfe, Iryo and Ouigo tags in their board colours (adifOperator), stacked in that order as one rounded block of equal width,
// the station name to its right, centred on it. Drawn at 3x so it stays crisp on 2x and 3x screens; the white rim keeps the Renfe purple visible on the dark map.
const BLOCK = { scale: 3, tagH: 17, padX: 8, rim: 2, radius: 7, font: 11, nameFont: 12, gap: 5, ring: 3 };
const fontFamily = () => getComputedStyle(document.documentElement).getPropertyValue('--font-ui') || 'sans-serif';
// Only the first family: loading the whole list rejects where the fallback's local() font is missing.
const fontCheck = () => `700 11px ${fontFamily().split(',')[0]}`;
// highSpeed (#282): an all-trains station with no Cercanias line, today only Joaquin Sorolla; it shows the operator block.
const isHighSpeed = (st) => !!st.allTrains && !st.lines.length;
const drawOperatorImages = (name, dark) => {
  if (typeof document === 'undefined') return null; // unit tests have no canvas
  const { scale: k, tagH, padX, rim, radius, font, nameFont, gap, ring } = BLOCK;
  const family = fontFamily();
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `700 ${font}px ${family}`;
  const tagW = Math.ceil(Math.max(...OPERATORS.map((o) => measure.measureText(o).width))) + 2 * padX;
  const blockW = tagW + 2 * rim;
  const blockH = tagH * OPERATORS.length + 2 * rim;
  measure.font = `700 ${nameFont}px ${family}`;
  const nameX = ring + blockW + gap;
  const W = nameX + Math.ceil(measure.measureText(name).width) + 4;
  const H = blockH + 2 * ring; // the block is the tallest part, so the image's vertical centre is the block's
  const canvas = document.createElement('canvas');
  canvas.width = W * k; canvas.height = H * k;
  const c = canvas.getContext('2d');
  c.scale(k, k);
  c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(ring, ring, blockW, blockH, radius + rim); c.fill();
  c.save(); c.beginPath(); c.roundRect(ring + rim, ring + rim, tagW, blockH - 2 * rim, radius); c.clip();
  c.font = `700 ${font}px ${family}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  OPERATORS.forEach((o, i) => {
    const y = ring + rim + i * tagH;
    c.fillStyle = adifBadge({ company: o }).colour; c.fillRect(ring + rim, y, tagW, tagH);
    c.fillStyle = '#ffffff'; c.fillText(o, ring + blockW / 2, y + tagH / 2 + 0.5);
  });
  c.restore();
  c.font = `700 ${nameFont}px ${family}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3.5;
  c.strokeStyle = dark ? '#14161f' : '#ffffff'; c.strokeText(name, nameX, H / 2);
  c.fillStyle = dark ? '#ffffff' : '#1a1a1a'; c.fillText(name, nameX, H / 2);
  const blockImage = c.getImageData(0, 0, canvas.width, canvas.height);
  // The selected outline: the same rounded block outlined, centred on it.
  const rc = document.createElement('canvas');
  rc.width = (blockW + 2 * ring) * k; rc.height = H * k;
  const r = rc.getContext('2d');
  r.scale(k, k); r.strokeStyle = CERCANIAS_RED; r.lineWidth = ring;
  r.beginPath(); r.roundRect(ring / 2, ring / 2, blockW + ring, blockH + ring, radius + rim + ring / 2); r.stroke();
  return { block: blockImage, ring: r.getImageData(0, 0, rc.width, rc.height), offsetX: -(ring + blockW / 2) };
};

/** Adds the Renfe sources and layers once the style is loaded; calling it again changes nothing. */
export const ensureRenfeLayers = (map, { shapes, stations, dark = false }) => {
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
  // shortcut: one operator image, for the first high-speed station; a second one would need an image per station.
  const hs = stations.find(isHighSpeed);
  const imageId = operatorImageId(dark);
  let offsetX = 0;
  if (hs) {
    const name = hs.name.replace('-', ' '); // the basemap spells it without the hyphen
    const drawn = (map.hasImage(imageId) ? null : drawOperatorImages(name, dark));
    if (drawn) {
      offsetX = drawn.offsetX;
      map.addImage(imageId, drawn.block, { pixelRatio: BLOCK.scale });
      if (!map.hasImage(OPERATOR_RING_IMAGE)) map.addImage(OPERATOR_RING_IMAGE, drawn.ring, { pixelRatio: BLOCK.scale });
      // The name is drawn in the app font; if it is still loading, draw again once it is there.
      // The text can come out wider, and updateImage rejects a new size, so the images are removed and added again and the layer offset follows.
      if (document.fonts && !document.fonts.check(fontCheck())) {
        document.fonts.load(fontCheck()).then(() => {
          const again = drawOperatorImages(name, dark);
          if (!map.hasImage(imageId)) return;
          [imageId, OPERATOR_RING_IMAGE].forEach((id) => map.removeImage(id));
          map.addImage(imageId, again.block, { pixelRatio: BLOCK.scale });
          map.addImage(OPERATOR_RING_IMAGE, again.ring, { pixelRatio: BLOCK.scale });
          if (map.getLayer(RENFE_OPERATORS_LAYER)) map.setLayoutProperty(RENFE_OPERATORS_LAYER, 'icon-offset', [again.offsetX, 0]);
        }).catch(() => {}); // no font: the block stays in the fallback font
      }
    }
  }

  // Opacity and widths are the Metro layers' (metroLayers in MapView.jsx), so Renfe reads as a peer under them.
  const stops = (v) => ['interpolate', ['linear'], ['zoom'], 6, v[0], 8, v[1], 10, v[2], 11.5, v[3], 13, v[4], 15, v[5], 17, v[6], 19, v[7]];
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
  add({ id: 'renfe-casing', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': '#000000', 'line-opacity': 0.15, 'line-width': stops([1.2, 1.8, 2.6, 3.4, 4.6, 6.2, 8.5, 11.0]) } }, beneath);
  add({ id: 'renfe-fill', type: 'line', source: SHAPES_SOURCE, layout: lineLayout,
    paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.35, 'line-width': stops([0.75, 1.2, 1.8, 2.4, 3.4, 4.8, 6.8, 9.0]) } }, beneath);
  // Layer min/maxzoom switch exactly at OPERATOR_BLOCK_ZOOM (a zoom expression in the layout would only switch at a whole zoom):
  // a high-speed station has the train icon below it and the operator block from it, never both and never neither.
  const stationLayout = { 'icon-image': STATION_IMAGE, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.45, 14, 0.7, 17, 0.95], 'icon-allow-overlap': true, 'icon-ignore-placement': true };
  add({ id: RENFE_STATIONS_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: 10, filter: ['!', ['get', 'highSpeed']], layout: stationLayout });
  add({ id: RENFE_STATIONS_HS_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: 10, maxzoom: OPERATOR_BLOCK_ZOOM, filter: ['get', 'highSpeed'], layout: stationLayout });
  // The tapped station gets a ring in its line colour.
  add({ id: SELECTED_LAYER, type: 'circle', source: STATIONS_SOURCE, minzoom: 10, filter: ['==', ['get', 'id'], ''],
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] } }); // under the operator block, which is wider and hides it; the block has its own outline
  // The operator block (#282) at a high-speed station, from OPERATOR_BLOCK_ZOOM; its ring is a strip, not a 14 px circle.
  add({ id: RENFE_OPERATORS_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: OPERATOR_BLOCK_ZOOM, filter: ['==', ['get', 'highSpeed'], true],
    layout: { 'icon-image': imageId, 'icon-anchor': 'left', 'icon-offset': [offsetX, 0], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  add({ id: OPERATORS_SELECTED_LAYER, type: 'symbol', source: STATIONS_SOURCE, minzoom: OPERATOR_BLOCK_ZOOM, filter: ['==', ['get', 'id'], ''],
    layout: { 'icon-image': OPERATOR_RING_IMAGE, 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
};

/** Rings the selected Renfe Station (null clears it). */
export const setRenfeSelected = (map, id) => {
  const same = ['==', ['get', 'id'], id || ''];
  if (map?.getLayer(SELECTED_LAYER)) map.setFilter(SELECTED_LAYER, same);
  // The block outline only at a high-speed station: the source holds every station, and the ring above is theirs.
  if (map?.getLayer(OPERATORS_SELECTED_LAYER)) map.setFilter(OPERATORS_SELECTED_LAYER, ['all', same, ['==', ['get', 'highSpeed'], true]]);
};
