import { Marker } from 'maplibre-gl';
import { dotScale } from './zoomCurve';

// The button on the map at Valencia Airport that opens the Flight Board. Centre of Terminal 1 (OpenStreetMap way 22954036), lng/lat.
export const AIRPORT_MARKER_LNGLAT = [-0.4738524, 39.4915192];

const PLANE = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>';

// The click stops here so the map drops no pin; the callback gets the event (the board gives the focus back to event.currentTarget).
export const createAirportMarkerElement = (label, onClick) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'airport-marker';
  el.title = label;
  el.setAttribute('aria-label', label);
  el.innerHTML = `<span class="airport-marker-plate">${PLANE}</span>`; // MapLibre owns the button's transform, so the zoom scale goes on the plate
  el.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
  return el;
};

// Hangs 10px below the spot: the metro station Aeroport is some 80 m north of it, and the marker must never cover its red dot.
// Scales like the metro dots, never below the 0.7 the Line overview uses; returns the cleanup.
export const addAirportMarker = (map, label, onClick) => {
  const el = createAirportMarkerElement(label, onClick);
  const plate = el.firstChild;
  const scale = () => { plate.style.transform = `scale(${Math.max(dotScale(map.getZoom()), 0.7)})`; };
  const marker = new Marker({ element: el, anchor: 'top', offset: [0, 10] }).setLngLat(AIRPORT_MARKER_LNGLAT).addTo(map);
  scale();
  map.on('zoom', scale);
  return () => { map.off('zoom', scale); marker.remove(); };
};
