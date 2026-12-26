// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { Marker } from 'maplibre-gl';
import { hideOffscreen, OFFSCREEN_MARGIN } from './offscreenMarker';

// A map that is a 400 x 800 screen where a longitude is 4 px and a latitude 8 px (LngLat limits the range); the Marker is the real MapLibre class.
const fakeMap = () => {
  const handlers = {};
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
  Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true });
  const shift = { x: 0 };
  const point = (x, y) => ({ x, y, _add(p) { this.x += p.x; this.y += p.y; return this; }, round() { return this; } });
  return {
    shift,
    project: vi.fn(({ lng, lat }) => point(lng * 4 + shift.x, lat * 8)),
    on: (t, f) => { (handlers[t] ||= []).push(f); },
    off: (t, f) => { handlers[t] = (handlers[t] || []).filter((g) => g !== f); },
    getContainer: () => container,
    getCanvasContainer: () => container,
    getBearing: () => 0,
    getPitch: () => 0,
    _camera: { transform: { width: 400, height: 800, isLocationOccluded: () => false, getCoveringTilesDetailsProvider: () => ({ allowWorldCopies: () => false }) } },
    _getUIString: (s) => s,
    fire: (t) => (handlers[t] || []).slice().forEach((f) => f({ type: t })),
  };
};
const at = (x, y) => [x / 4, y / 8]; // the position in screen pixels
const make = (map, px, py) => {
  const el = document.createElement('div');
  el.style.display = 'flex';
  const marker = hideOffscreen(new Marker({ element: el, anchor: 'center' }).setLngLat(at(px, py)), map).addTo(map);
  return { marker, el };
};

describe('hideOffscreen (#361)', () => {
  it('hides a marker far outside the screen and writes no style while it stays outside', () => {
    const map = fakeMap();
    const { el } = make(map, -500, 100);
    expect(el.style.display).toBe('none');
    const spy = vi.spyOn(el.style, 'transform', 'set');
    map.fire('move'); map.fire('move'); map.fire('moveend');
    expect(spy).not.toHaveBeenCalled();
    expect(el.style.display).toBe('none');
  });

  it('shows a marker on the screen with its own display and the MapLibre position', () => {
    const { el } = make(fakeMap(), 100, 200);
    expect(el.style.display).toBe('flex');
    expect(el.style.transform).toContain('translate(100px, 200px)');
  });

  it('keeps a marker inside the margin visible', () => {
    const { el } = make(fakeMap(), -OFFSCREEN_MARGIN + 1, 100);
    expect(el.style.display).toBe('flex');
  });

  it('restores the display and writes the new position when it comes back', () => {
    const { marker, el } = make(fakeMap(), -500, 100);
    marker.setLngLat(at(50, 60));
    expect(el.style.display).toBe('flex');
    expect(el.style.transform).toContain('translate(50px, 60px)');
    marker.setLngLat(at(900, 60));
    expect(el.style.display).toBe('none');
  });

  it('shows it when the map moves and brings it near', () => {
    const map = fakeMap();
    const { el } = make(map, -500, 100);
    map.shift.x = 600;
    map.fire('move');
    expect(el.style.display).toBe('flex');
    expect(el.style.transform).toContain('translate(100px, 100px)');
  });

  it('reads the screen size again when the map is resized', () => {
    const map = fakeMap();
    const { el } = make(map, 700, 100);
    expect(el.style.display).toBe('none');
    Object.defineProperty(map.getContainer(), 'clientWidth', { value: 800 }); // the phone is turned
    map.fire('resize'); map.fire('moveend'); // the order of MapLibre's resize()
    expect(el.style.display).toBe('flex');
  });

  it('shows it after remove while hidden and addTo near the screen', () => {
    const map = fakeMap();
    const { marker, el } = make(map, -500, 100);
    marker.remove();
    marker.setLngLat(at(10, 10));
    marker.addTo(map);
    expect(el.style.display).toBe('flex');
  });

  it('does nothing when the marker has no _update function', () => {
    const el = document.createElement('div');
    const fake = { _update: undefined, getElement: () => el };
    expect(hideOffscreen(fake, fakeMap())).toBe(fake);
    expect(fake._update).toBeUndefined();
  });

  it('wraps an _update that the installed MapLibre Marker really has', () => {
    expect(typeof new Marker()._update).toBe('function');
  });
});
