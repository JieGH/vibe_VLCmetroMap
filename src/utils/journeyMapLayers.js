// MapLibre side of the Journey Overlay (#178): a GeoJSON source with line and dot layers, DOM label markers,
// the map declutter and the camera frame. Pure shape lives in services/journeyPlanner/journeyOverlay.js.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Marker, LngLatBounds } from 'maplibre-gl';
import { Badges } from '../components/journey/journeyParts';
import { EntrySign, ExitSign, TransferSign } from '../components/journey/EntryExitSigns';
import { fitBoundsOptions, CAMERA_EASE_MS } from './mapCamera';
import { sheetPx } from './journeySheet';
import { walkColor } from '../services/journeyPlanner/journeyOverlay';
import { escapeHtml } from './escapeHtml';
import { OPEN_MENU } from './layout';
import { DISC_GROUP_PX, placeLabels, groupStops, focusLeg, screenLength, collides } from './labelPlacement';

export const JOURNEY_SOURCE = 'journey-overlay-src';
const LAYERS = ['journey-casing', 'journey-line', 'journey-dash', 'journey-dot-small', 'journey-dot-ring'];
// The Lines (and the EMT ribbons and walk links that share the bus layers) hidden while a Journey shows.
const NETWORK_LAYERS = ['renfe-casing', 'renfe-fill', 'renfe-stations', 'renfe-stations-hs', 'renfe-stations-selected', 'renfe-operators', 'renfe-operators-selected', 'metro-casing', 'metro-fill', 'bus-routes-casing', 'bus-routes-fill', 'bus-feeder-walk-layer', 'bus-walk-radius-fill', 'bus-walk-radius-line'];
/** index.css hides Stations, EMT stops, live Vehicles and the Map Ping under this class. */
export const ACTIVE_CLASS = 'journey-overlay-on';
// What a fit keeps between the route and the screen edge or a fixed element: a sign disc is 24 px and the blue dot 16.
export const FIT_GAP = { top: 22, side: 40, bottom: 20 };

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
  // Only walks are dashed. A theme flip replaces the style, so the layer is made again with the other colour.
  const dark = document.documentElement.getAttribute('data-theme') !== 'light';
  const line = (id, extra) => map.addLayer({ id, type: 'line', source: JOURNEY_SOURCE, layout: { 'line-cap': 'round', 'line-join': 'round' }, ...extra });
  line('journey-casing', { filter: ['==', ['get', 'k'], 'line'], paint: { 'line-color': '#ffffff', 'line-width': 0 } });
  line('journey-line', { filter: ['all', ['==', ['get', 'k'], 'line'], ['!=', ['get', 'dash'], 1]], paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } });
  line('journey-dash', { filter: ['all', ['==', ['get', 'k'], 'line'], ['==', ['get', 'dash'], 1]], paint: { 'line-color': dark ? walkColor(true) : ['get', 'color'], 'line-width': 3.5, 'line-dasharray': [1.2, 1.6] } });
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

// What sits over the map, by the edge it pushes: the bar on top, the sidebar on the left, the locate button above the sheet.
const FIXED_UI = { bar: '.sidebar-toggle-btn, .search-field, .quick-access', sidebar: OPEN_MENU, locate: '.locate-button' };
const BADGE_MIN_LEG_PX = 70; // a shorter Ride Leg has no room for its badges
const DISC_H_PX = 24;
// The discs grow with the Font size setting (rem), so they share a disc sooner.
const textScale = () => Number(document.documentElement?.style.getPropertyValue('--font-scale')) || 1;
const rectAt = (x, y, w, h) => ({ l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 });
const sizeOf = (el, w = 0, h = 0) => ({ w: el.offsetWidth || w, h: el.offsetHeight || h });

/** The fixed UI and the sheet over the map, relative to the map. The sheet takes its target height: it animates between sizes. */
export const uiRects = (map, sheetSize) => {
  const box = map.getContainer().getBoundingClientRect();
  const rel = (r, k) => ({ k, l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top });
  const out = Object.entries(FIXED_UI).flatMap(([k, sel]) => [...document.querySelectorAll(sel)]
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.right > box.left && r.left < box.left + box.width).map((r) => rel(r, k)));
  const sheet = document.querySelector('aside');
  if (sheet) {
    const r = sheet.getBoundingClientRect();
    const portrait = sheet.getAttribute('data-landscape') !== 'true';
    out.push(portrait ? rel({ left: r.left, right: r.right, top: window.innerHeight - sheetPx(sheetSize, window.innerHeight), bottom: window.innerHeight }, 'sheet') : rel(r, 'panel'));
  }
  return out;
};

/** What the labels must keep clear of, relative to the map: the fixed UI, the sheet and the blue dot. */
export const fixedObstacles = (map, sheetSize) => {
  const out = uiRects(map, sheetSize);
  const box = map.getContainer().getBoundingClientRect();
  const dot = map.getContainer().querySelector('.user-location-dot')?.getBoundingClientRect();
  if (dot?.width) out.push({ l: dot.left - box.left - 4, r: dot.right - box.left + 4, t: dot.top - box.top - 4, b: dot.bottom - box.top + 4 });
  return out;
};

/**
 * The map markers of a built overlay: sign discs on the stops, line badges on the route, get-off names and the
 * `place` decides what is shown where, from screen positions only: call it on creation, zoomend,
 * moveend and a sheet size change, never on a live fix. `remove` takes every marker off the map.
 * @param {{stops, badges, names}} built from buildJourneyOverlay
 */
export const createJourneyMarkers = (map, built) => {
  const put = (className, inner, coord) => {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = inner;
    return new Marker({ element: el, anchor: 'center' }).setLngLat(coord).addTo(map);
  };
  const badges = built.badges.map((b) => put('journey-badges', html(createElement(Badges, { leg: { mode: b.mode, lines: b.lines } })), b.coord));
  const names = built.names.map((n) => put('journey-name', escapeHtml(n.name), n.coord));
  let discs = [];

  const place = ({ view, step = null, sheetSize = 'medium' } = {}) => {
    const box = map.getContainer().getBoundingClientRect();
    const area = { left: 0, top: 0, right: box.width, bottom: box.height };
    const trip = view === 'trip';
    const focus = trip ? focusLeg(step, built.badges.map((b) => b.legIndex)) : null;

    const stops = built.stops.map((s) => ({ ...s, ...map.project(s.coord) }));
    const groups = groupStops(stops, DISC_GROUP_PX * textScale());
    discs.forEach((m) => m.remove());
    // Exit then entry in one disc is a Transfer; zoomed in, the two stops part and each shows its own sign.
    const isTransfer = (g) => g.signs.join() === 'exit,entry';
    const signsOf = (g) => (isTransfer(g) ? [TransferSign] : g.signs.map((sg) => (sg === 'exit' ? ExitSign : EntrySign)));
    discs = groups.map((g) => put('journey-disc', signsOf(g).map((Sign) => html(createElement(Sign, { size: 18 }))).join(''), built.stops[g.at].coord));
    const discRects = groups.map((g, k) => { const { w, h } = sizeOf(discs[k].getElement(), signsOf(g).length * 19 + 5, DISC_H_PX * textScale()); return rectAt(g.x, g.y, w, h); });

    const fixed = fixedObstacles(map, sheetSize);
    const entries = []; // { marker, item }
    built.badges.forEach((b, k) => {
      const el = badges[k].getElement();
      const { w, h } = sizeOf(el);
      const mid = map.project(b.coord);
      const blocked = screenLength(b.path.map((c) => map.project(c))) < BADGE_MIN_LEG_PX * textScale() || discRects.some((r) => collides(r, rectAt(mid.x, mid.y, w, h)));
      // On the walk and board steps the middle of the ride is usually off screen or under the sheet.
      const boarding = trip && step?.kind !== 'ride' && b.legIndex === focus;
      const unseen = mid.x < 0 || mid.y < 0 || mid.x > area.right || mid.y > area.bottom || fixed.some((r) => collides(r, rectAt(mid.x, mid.y, w, h)));
      if (!blocked && !(boarding && unseen)) { badges[k].setLngLat(b.coord); entries.push({ marker: badges[k], item: { ...mid, w, h, sides: ['center'], priority: 2 } }); return; }
      // The entry disc must still tell the line while the user walks to it or waits for it.
      if (boarding) {
        badges[k].setLngLat(b.entry);
        entries.push({ marker: badges[k], item: { ...map.project(b.entry), w, h, priority: 0 } });
      } else entries.push({ marker: badges[k], item: null });
    });
    built.names.forEach((n, k) => {
      const { w, h } = sizeOf(names[k].getElement());
      entries.push({ marker: names[k], item: { ...map.project(n.coord), w, h, priority: trip ? (n.legIndex === focus ? 0 : 3) : 1 } });
    });

    const live = entries.filter((e) => e.item);
    const placed = placeLabels(live.map((e) => e.item), { area, obstacles: [...discRects, ...fixed], scale: textScale() });
    entries.filter((e) => !e.item).forEach((e) => { e.marker.getElement().style.visibility = 'hidden'; });
    live.forEach((e, k) => {
      e.marker.setOffset(placed[k].offset);
      e.marker.getElement().style.visibility = placed[k].hidden ? 'hidden' : '';
    });
  };

  const remove = () => { [...badges, ...names, ...discs].forEach((m) => m.remove()); discs = []; };
  return { place, remove };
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

const MIN_MAP_ROOM_PX = 120; // fitBounds needs padding below the map size, so a narrow phone at a large scale keeps this much map

/**
 * Camera padding from the measured rects of the fixed UI and the sheet (relative to the map, each with its kind from uiRects):
 * the bar pushes the top, the sidebar the left, a landscape panel the right, the sheet and the locate button above it the
 * bottom. Nothing is a constant of the bar's place: the safe area, Android's lower bar and the text size are all in the rects.
 */
export const journeyPadding = ({ width, height, rects = [], scale = textScale() }) => {
  const side = Math.round(Math.min(FIT_GAP.side * scale, Math.max(FIT_GAP.side, (width - MIN_MAP_ROOM_PX) / 2)));
  const pad = { top: 0, left: side, right: side, bottom: 0 };
  let low = height; // the highest top of anything along the bottom
  let sheetTop = height;
  rects.forEach((r) => {
    if (r.k === 'bar') pad.top = Math.max(pad.top, Math.round(r.b));
    else if (r.k === 'sidebar' && r.r < width * 0.6) pad.left = Math.max(pad.left, Math.round(r.r) + 12);
    else if (r.k === 'panel') pad.right = Math.max(pad.right, Math.round(width - r.l) + FIT_GAP.side);
    else low = Math.min(low, r.t);
    if (r.k === 'sheet') sheetTop = Math.min(sheetTop, r.t);
  });
  pad.top += FIT_GAP.top;
  // The map keeps at least MIN_MAP_ROOM_PX of height: the locate button gives way before the sheet does.
  const floor = Math.round(height - sheetTop + FIT_GAP.bottom);
  pad.bottom = Math.max(floor, Math.min(Math.round(height - low + FIT_GAP.bottom), height - pad.top - MIN_MAP_ROOM_PX));
  return pad;
};

/** True when every frame point is already on screen (so a late route needs no camera move). */
export const frameInView = (map, frame) => {
  const b = map.getBounds?.();
  return Boolean(b && frame?.every((p) => b.contains(p)));
};

// The padding a fit keeps: clear of the bar, the sheet (at its target height), the locate button, the sidebar and the sides.
const paddingNow = (map, sheetSize) => {
  const c = map.getContainer();
  return journeyPadding({ width: c.clientWidth, height: c.clientHeight, rects: uiRects(map, sheetSize) });
};

/** True when every frame point is inside the area a fit would leave free (not under the search bar, the sheet or the edge). */
export const frameInPaddedView = (map, frame, { sheetSize = 'medium' } = {}) => {
  const c = map.getContainer?.();
  if (!c || !map.project || !frame?.length) return false;
  const pad = paddingNow(map, sheetSize);
  return frame.every((p) => {
    const { x, y } = map.project(p);
    return x >= pad.left && x <= c.clientWidth - pad.right && y >= pad.top && y <= c.clientHeight - pad.bottom;
  });
};

/** Frames points above (or beside) the sheet. Called on view or step change only, never on a live tick. */
export const fitJourneyFrame = (map, frame, { view, sheetSize = 'medium', duration = CAMERA_EASE_MS } = {}) => {
  if (!frame?.length) return;
  const padding = paddingNow(map, sheetSize);
  const bounds = frame.reduce((b, p) => b.extend(p), new LngLatBounds(frame[0], frame[0]));
  map.fitBounds(bounds, fitBoundsOptions(padding, { maxZoom: view === 'trip' ? 17 : 16, duration, essential: true }));
};

/** Removes everything the overlay added and restores the network. Safe mid style swap. */
export const removeJourneyOverlay = (map) => {
  try {
    LAYERS.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
    if (map.getSource(JOURNEY_SOURCE)) map.removeSource(JOURNEY_SOURCE);
    setNetworkHidden(map, false);
  } catch { /* style mid-swap: the new style has none of it */ }
};
