// MapLibre side of the Journey Overlay (#178): a GeoJSON source with line and dot layers, DOM label markers,
// the map declutter and the camera frame. Pure shape lives in services/journeyPlanner/journeyOverlay.js.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Marker, LngLatBounds } from 'maplibre-gl';
import { Badges } from '../components/journey/journeyParts';
import { EntrySign, ExitSign, TransferSign } from '../components/journey/EntryExitSigns';
import { fitBoundsOptions, CAMERA_EASE_MS } from './mapCamera';
import { sheetPx } from './journeySheet';
import { DISC_GROUP_PX, placeLabels, groupStops, focusLeg, screenLength, collides } from './labelPlacement';

export const JOURNEY_SOURCE = 'journey-overlay-src';
const LAYERS = ['journey-casing', 'journey-line', 'journey-dash', 'journey-dot-small', 'journey-dot-ring'];
// The Lines (and the EMT ribbons and walk links that share the bus layers) hidden while a Journey shows.
const NETWORK_LAYERS = ['metro-casing', 'metro-fill', 'bus-routes-casing', 'bus-routes-fill', 'bus-feeder-walk-layer', 'bus-walk-radius-fill', 'bus-walk-radius-line'];
/** index.css hides Stations, EMT stops, live Vehicles and the Map Ping under this class. */
export const ACTIVE_CLASS = 'journey-overlay-on';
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

const FIXED_UI = '.sidebar-toggle-btn, .search-toggle-btn, .feedback-chip, .locate-button';
const BADGE_MIN_LEG_PX = 70; // a shorter Ride Leg has no room for its badges
const DISC_H_PX = 24;
// The discs grow with the Font size setting (rem), so they share a disc sooner.
const textScale = () => Number(document.documentElement?.style.getPropertyValue('--font-scale')) || 1;
const rectAt = (x, y, w, h) => ({ l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 });
const sizeOf = (el, w = 0, h = 0) => ({ w: el.offsetWidth || w, h: el.offsetHeight || h });

/** What the labels must keep clear of, relative to the map: the fixed UI, the sheet and the blue dot. */
export const fixedObstacles = (map, sheetSize) => {
  const box = map.getContainer().getBoundingClientRect();
  const rel = (r, pad = 0) => ({ l: r.left - box.left - pad, r: r.right - box.left + pad, t: r.top - box.top - pad, b: r.bottom - box.top + pad });
  const out = [...document.querySelectorAll(FIXED_UI)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => rel(r));
  const sheet = document.querySelector('aside');
  if (sheet) {
    const r = sheet.getBoundingClientRect();
    // The sheet animates between sizes: in portrait take its target height, not the rect of this frame.
    const portrait = sheet.getAttribute('data-landscape') !== 'true';
    out.push(rel(portrait ? { left: r.left, right: r.right, top: window.innerHeight - sheetPx(sheetSize, window.innerHeight), bottom: window.innerHeight } : r));
  }
  const dot = map.getContainer().querySelector('.user-location-dot')?.getBoundingClientRect();
  if (dot?.width) out.push(rel(dot, 4));
  return out;
};

/**
 * The map markers of a built overlay: sign discs on the stops, line badges on the route, get-off names and the
 * Destination pill. `place` decides what is shown where, from screen positions only: call it on creation, zoomend,
 * moveend and a sheet size change, never on a live fix. `remove` takes every marker off the map.
 * @param {{stops, badges, names, dest}} built from buildJourneyOverlay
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
  const dest = put('journey-dest', escapeHtml(built.dest.name), built.dest.coord);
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
    const { w, h } = sizeOf(dest.getElement());
    entries.push({ marker: dest, item: { ...map.project(built.dest.coord), w, h, priority: trip ? 1 : 0, must: true } });

    const live = entries.filter((e) => e.item);
    const placed = placeLabels(live.map((e) => e.item), { area, obstacles: [...discRects, ...fixed], scale: textScale() });
    entries.filter((e) => !e.item).forEach((e) => { e.marker.getElement().style.visibility = 'hidden'; });
    live.forEach((e, k) => {
      e.marker.setOffset(placed[k].offset);
      e.marker.getElement().style.visibility = placed[k].hidden ? 'hidden' : '';
    });
  };

  const remove = () => { [...badges, ...names, dest, ...discs].forEach((m) => m.remove()); discs = []; };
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

/** Padding that keeps the frame clear of the search bar, the sheet and a 10rem pill centred on its stop. */
export const journeyPadding = ({ landscape, width, height, sheetRect, sheetHeight, scale = textScale() }) => {
  const { top, bottom } = FIT_PAD;
  const mapWidth = landscape ? sheetRect?.left ?? width : width;
  const side = Math.round(Math.min(FIT_PAD.side * scale, Math.max(FIT_PAD.side, (mapWidth - MIN_MAP_ROOM_PX) / 2)));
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

// The padding a fit keeps: clear of the search bar, the sheet (at its target height) and the sides.
const paddingNow = (sheetSize) => {
  const side = document.querySelector('aside[data-landscape="true"]');
  return journeyPadding({ landscape: Boolean(side), width: window.innerWidth, height: window.innerHeight, sheetRect: side?.getBoundingClientRect(), sheetHeight: sheetPx(sheetSize, window.innerHeight) });
};

/** True when every frame point is inside the area a fit would leave free (not under the search bar, the sheet or the edge). */
export const frameInPaddedView = (map, frame, { sheetSize = 'medium' } = {}) => {
  const c = map.getContainer?.();
  if (!c || !map.project || !frame?.length) return false;
  const pad = paddingNow(sheetSize);
  return frame.every((p) => {
    const { x, y } = map.project(p);
    return x >= pad.left && x <= c.clientWidth - pad.right && y >= pad.top && y <= c.clientHeight - pad.bottom;
  });
};

/** Frames points above (or beside) the sheet. Called on view or step change only, never on a live tick. */
export const fitJourneyFrame = (map, frame, { view, sheetSize = 'medium', duration = CAMERA_EASE_MS } = {}) => {
  if (!frame?.length) return;
  const padding = paddingNow(sheetSize);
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
