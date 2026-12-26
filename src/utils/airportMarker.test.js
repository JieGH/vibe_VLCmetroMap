// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createAirportMarkerElement, addAirportMarker } from './airportMarker';
import { dotScale } from './zoomCurve';

const h = vi.hoisted(() => ({ marker: null }));
vi.mock('maplibre-gl', () => ({
  Marker: class { constructor({ element }) { this.el = element; h.marker = this; } setLngLat() { return this; } addTo() { return this; } remove() { this.removed = true; } },
}));

const fakeMap = (zoom) => {
  const listeners = new Set();
  return { zoom, getZoom() { return this.zoom; }, on: (_, f) => listeners.add(f), off: (_, f) => listeners.delete(f), fire() { listeners.forEach((f) => f()); }, listeners };
};

describe('airport marker', () => {
  it('is a labelled button whose click opens the board and does not reach the map', () => {
    const onClick = vi.fn();
    const outer = vi.fn();
    const wrap = document.createElement('div');
    wrap.addEventListener('click', outer);
    const el = createAirportMarkerElement('Airport flights', onClick);
    wrap.appendChild(el);
    el.click();
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('aria-label')).toBe('Airport flights');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('scales its plate like the metro dots with a floor of 0.7, on every zoom event, and cleans up', () => {
    const map = fakeMap(16);
    const stop = addAirportMarker(map, 'x', () => {});
    const plate = h.marker.el.querySelector('.airport-marker-plate');
    expect(plate.style.transform).toBe(`scale(${dotScale(16)})`);
    map.zoom = 18; map.fire();
    const zoomedIn = parseFloat(plate.style.transform.slice(6));
    map.zoom = 12; map.fire();
    expect(parseFloat(plate.style.transform.slice(6))).toBeLessThan(zoomedIn);
    map.zoom = 1; map.fire();
    expect(plate.style.transform).toBe('scale(0.7)');
    stop();
    expect(map.listeners.size).toBe(0);
    expect(h.marker.removed).toBe(true);
  });
});
