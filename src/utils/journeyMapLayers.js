// MapLibre side of the Journey Overlay (#178): a GeoJSON source with line and dot layers, DOM label markers,
// the map declutter and the camera frame. Pure shape lives in services/journeyPlanner/journeyOverlay.js.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Marker, LngLatBounds } from 'maplibre-gl';
import { MetroMark, EmtMark } from '../components/ModeMarks';
import { Badges } from '../components/journey/journeyParts';
import { EntrySign, ExitSign } from '../components/journey/EntryExitSigns';
import { fitBoundsOptions, CAMERA_EASE_MS } from './mapCamera';
import { sheetPx } from './journeySheet';
import { placeLabels, labelPriorities } from './labelPlacement';

export const JOURNEY_SOURCE = 'journey-overlay-src';
const LAYERS = ['journey-casing', 'journey-line', 'journey-dash', 'journey-dot-small', 'journey-dot-ring'];
// The Lines (and the EMT ribbons and walk links that share the bus layers) hidden while a Journey shows.
const NETWORK_LAYERS = ['metro-casing', 'metro-fill', 'bus-routes-casing', 'bus-routes-fill', 'bus-feeder-walk-layer', 'bus-walk-radius-fill', 'bus-walk-radius-line'];
/** index.css hides Stations, EMT stops, live Vehicles and the Map Ping under this class. */
export const ACTIVE_CLASS = 'journey-overlay-on';
/** A name pill sits this far above its stop, clear of the ring dot and the line. */
export const LABEL_OFFSET_PX = 20;
/** The search bar's bottom edge: labels are kept below it. */
const SEARCH_BAR_PX = 72;
export const FIT_PAD = { top: 96, side: 92, bottom: 68 };

const empty = { type: 'FeatureCollection', features: [] };

/** Adds the source and layers once per style. Returns false while the style is not ready. */
export const ensureJourneyLayers = (map) => {
  if (!map) return false;
  // Not isStyleLoaded(): it stays false while any tile loads, and the animated Vehicles keep tiles coming.
  // addSource only needs the style itself; it throws until then, and 'style.load' draws again.
  try {
    if (map.getSource(JOURNEY_SOURCE)) return true;
    map.addSource(JOURNEY_SOURCE, { type: 'geojson', data: empty });
  } catch { return false; }
  const line = (id, extra) => map.addLayer({ id, type: 'line', source: JOURNEY_SOURCE, layout: { 'line-cap': 'round', 'line-join': 'round' }, ...extra });
  line('journey-casing', { filter: ['==', ['get', 'k'], 'line'], paint: { 'line-color': '#ffffff', 'line-width': 0 } });
  line('journey-line', { filter: ['all', ['==', ['get', 'k'], 'line'], ['!=', ['get', 'dash'], 1]], paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } });
  line('journey-dash', { filter: ['all', ['==', ['get', 'k'], 'line'], ['==', ['get', 'dash'], 1]], paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-dasharray': [1.2, 1.6] } });
  map.addLayer({ id: 'journey-dot-small', type: 'circle', source: JOURNEY_SOURCE, filter: ['all', ['==', ['get', 'k'], 'dot'], ['!=', ['get', 'ring'], 1]], paint: { 'circle-radius': 3.5, 'circle-color': ['get', 'color'] } });
  map.addLayer({ id: 'journey-dot-ring', type: 'circle', source: JOURNEY_SOURCE, filter: ['all', ['==', ['get', 'k'], 'dot'], ['==', ['get', 'ring'], 1]], paint: { 'circle-radius': 6.5, 'circle-color': '#ffffff', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 } });
  return true;
};

/** Draws `{lines, dots}` from buildJourneyOverlay. */
export const setJourneyData = (map, { lines, dots }) => {
  if (!ensureJourneyLayers(map)) return;
  map.getSource(JOURNEY_SOURCE).setData({
    type: 'FeatureCollection',
    features: [
      ...lines.map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.coords }, properties: { k: 'line', color: l.color, dash: l.dash ? 1 : 0 } })),
      ...dots.map((d) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: d.coord }, properties: { k: 'dot', color: d.color, ring: d.ring ? 1 : 0 } })),
    ],
  });
};

/** Hides (or restores) the unrelated network: Line layers here, Stations / EMT stops / Vehicles / Map Ping by CSS. */
export const setNetworkHidden = (map, hidden) => {
  map.getContainer().classList.toggle(ACTIVE_CLASS, hidden);
  NETWORK_LAYERS.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', hidden ? 'none' : 'visible'); });
};

const html = (node) => renderToStaticMarkup(node);
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** One label pill: sign(s), the mode mark, then the name and / or every line badge. Below-labels hang under their stop. */
export const createJourneyLabelMarker = (map, label) => {
  const el = document.createElement('div');
  el.className = `journey-label-pill${label.role === 'dest' ? ' is-dest' : ''}`;
  const signs = (label.signs ?? []).map((s) => html(createElement(s === 'exit' ? ExitSign : EntrySign, { size: 14 }))).join('');
  const mark = label.mode === 'metro' ? html(createElement(MetroMark, { size: 14 })) : label.mode === 'bus' ? html(createElement(EmtMark, { size: 14 })) : '';
  const name = label.name != null ? `<span class="journey-label-name">${escapeHtml(label.name)}</span>` : '';
  const badges = label.lines ? html(createElement(Badges, { leg: { mode: label.mode, lines: label.lines } })) : '';
  el.innerHTML = `${signs}${mark}<span class="journey-label-body">${name}${badges}</span>`;
  // Centre anchor: placeJourneyLabels moves it (above, below, right or left of the stop) from its measured size.
  return new Marker({ element: el, anchor: 'center', offset: [0, -LABEL_OFFSET_PX] }).setLngLat(label.coord).addTo(map);
};

/** The part of the map the user sees: below the search bar, above the sheet (left of it in landscape). */
const visibleArea = (map, sheetSize) => {
  const c = map.getContainer();
  const width = c.clientWidth;
  const height = c.clientHeight;
  const side = document.querySelector('aside[data-landscape="true"]');
  const pad = journeyPadding({ landscape: Boolean(side), width, height, sheetRect: side?.getBoundingClientRect(), sheetHeight: sheetPx(sheetSize, height) });
  return { left: 0, top: SEARCH_BAR_PX, right: width - (side ? pad.right - FIT_PAD.side : 0), bottom: height - (pad.bottom - FIT_PAD.bottom) };
};

/**
 * Places the label markers so they do not cover each other, and hides one that fits nowhere. Screen position only:
 * call on creation, zoomend and moveend. `labels` and `markers` are parallel.
 */
export const placeJourneyLabels = (map, markers, labels, { step = null, sheetSize = 'medium' } = {}) => {
  const priority = labelPriorities(labels, step);
  const items = markers.map((m, k) => {
    const { x, y } = map.project(labels[k].coord);
    const el = m.getElement();
    return { x, y, w: el.offsetWidth, h: el.offsetHeight, priority: priority[k], below: labels[k].below };
  });
  placeLabels(items, visibleArea(map, sheetSize)).forEach(({ offset, hidden }, k) => {
    markers[k].setOffset(offset);
    markers[k].getElement().style.visibility = hidden ? 'hidden' : '';
  });
};

/**
 * The live fix as the blue dot. The app turns a fix into a Map Ping (hidden here), so draw it unless MapView
 * already shows its own dot. Returns the marker to keep, or null.
 */
export const syncLiveFix = (map, marker, position) => {
  const own = map.getContainer().querySelector('.user-location-marker:not(.journey-me)');
  if (!position || own) { marker?.remove(); return null; }
  const m = marker ?? (() => {
    const el = document.createElement('div');
    el.className = 'user-location-marker journey-me';
    el.innerHTML = '<div class="user-location-dot"></div>';
    return new Marker({ element: el });
  })();
  return m.setLngLat(position).addTo(map);
};

/** Padding that keeps the frame clear of the search bar, the sheet and a 160px pill centred on its stop. */
export const journeyPadding = ({ landscape, width, height, sheetRect, sheetHeight }) => {
  const { top, side, bottom } = FIT_PAD;
  if (landscape) return { top, left: side, right: Math.round(width - (sheetRect?.left ?? width)) + side, bottom };
  // The sheet's target height, not its live rect: it is still animating from the list height when the fit runs.
  const sheet = sheetHeight ?? height - (sheetRect?.top ?? height);
  return { top, left: side, right: side, bottom: Math.round(sheet) + bottom };
};

/** True when every frame point is already on screen (so a late route needs no camera move). */
export const frameInView = (map, frame) => {
  const b = map.getBounds?.();
  return Boolean(b && frame?.every((p) => b.contains(p)));
};

/** Frames points above (or beside) the sheet. Called on view or step change only, never on a live tick. */
export const fitJourneyFrame = (map, frame, { view, sheetSize = 'medium' } = {}) => {
  if (!frame?.length) return;
  const side = document.querySelector('aside[data-landscape="true"]');
  const padding = journeyPadding({ landscape: Boolean(side), width: window.innerWidth, height: window.innerHeight, sheetRect: side?.getBoundingClientRect(), sheetHeight: sheetPx(sheetSize, window.innerHeight) });
  const bounds = frame.reduce((b, p) => b.extend(p), new LngLatBounds(frame[0], frame[0]));
  map.fitBounds(bounds, fitBoundsOptions(padding, { maxZoom: view === 'trip' ? 17 : 16, duration: CAMERA_EASE_MS, essential: true }));
};

/** Removes everything the overlay added and restores the network. Safe mid style swap. */
export const removeJourneyOverlay = (map) => {
  try {
    LAYERS.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
    if (map.getSource(JOURNEY_SOURCE)) map.removeSource(JOURNEY_SOURCE);
    setNetworkHidden(map, false);
  } catch { /* style mid-swap: the new style has none of it */ }
};
