// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { addRegionPicture, REGION_PICTURE_ID } from './regionPicture';
import { resetMapPictureSwitch } from './mapPictureSwitch';
import { bbox } from '../../scripts/basemap_pin.json';

const fakeMap = (layers = [['background', undefined], ['earth', 'protomaps'], ['water', 'protomaps']]) => {
  const sources = {}; const waits = new Map();
  const fire = (event) => { const run = [...(waits.get(event) ?? [])]; waits.delete(event); run.forEach((f) => f()); };
  return {
    sources, added: [], moving: false,
    once(event, fn) { waits.set(event, [...(waits.get(event) ?? []), fn]); },
    off(event, fn) { waits.set(event, (waits.get(event) ?? []).filter((f) => f !== fn)); },
    idle: async () => { fire('idle'); await new Promise((r) => setTimeout(r, 0)); },
    move: () => fire('movestart'),
    isMoving() { return this.moving; },
    getSource: (id) => sources[id],
    getLayersOrder: () => layers.map(([id]) => id),
    getLayer: (id) => ({ id, source: layers.find(([l]) => l === id)[1] }),
    addSource(id, s) { sources[id] = s; },
    addLayer(layer, before) { this.added.push([layer, before]); },
  };
};
const stay = () => true;
const answer = (ok) => vi.fn(async () => ({ ok, blob: async () => null }));
beforeEach(() => { localStorage.clear(); resetMapPictureSwitch(); delete navigator.connection; vi.stubGlobal('fetch', answer(true)); });
const shown = async (map, theme = 'light', current = stay) => { addRegionPicture(map, theme, current); await map.idle(); map.move(); };

describe('the Region Picture on the map', () => {
  it('is fetched once the map is idle, and put on it at the first movement: under all tiles, below zoom 14', async () => {
    const map = fakeMap();
    addRegionPicture(map, 'light', stay);
    expect(fetch).not.toHaveBeenCalled();
    await map.idle();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('region-light'));
    expect(map.sources).toEqual({}); // nothing is drawn again while the map stands still
    map.move();
    const [w, s, e, n] = bbox.split(',').map(Number);
    expect(map.sources[REGION_PICTURE_ID]).toEqual({ type: 'image', url: expect.stringContaining('region-light'), coordinates: [[w, n], [e, n], [e, s], [w, s]] });
    expect(map.added).toEqual([[{ id: 'region-picture', type: 'raster', source: 'region-picture', maxzoom: 14, paint: { 'raster-fade-duration': 0 } }, 'earth']]);
  });

  it('goes on at once when the map is already moving', async () => {
    const map = fakeMap();
    map.moving = true;
    addRegionPicture(map, 'dark', stay);
    await map.idle();
    expect(map.sources[REGION_PICTURE_ID].url).toContain('region-dark');
  });

  it('adds nothing when the file cannot be loaded', async () => {
    for (const failing of [answer(false), vi.fn(async () => { throw new TypeError('offline'); })]) {
      vi.stubGlobal('fetch', failing);
      const map = fakeMap();
      await shown(map);
      expect(map.sources).toEqual({});
    }
  });

  it('adds nothing when the wait is stale or dropped, or the picture is already there', async () => {
    const stale = fakeMap();
    await shown(stale, 'light', () => false);
    expect(stale.sources).toEqual({});
    const dropped = fakeMap();
    const drop = addRegionPicture(dropped, 'light', stay);
    await dropped.idle();
    drop();
    dropped.move();
    expect(dropped.sources).toEqual({});
    const twice = fakeMap(); // a restored graphics context brings the style back with the picture in it
    twice.sources[REGION_PICTURE_ID] = {};
    await shown(twice);
    expect(twice.added).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1); // the dropped one's
  });

  it('adds nothing over the online fallback map, which has no protomaps layers', async () => {
    const map = fakeMap([['basemap-light-tiles', 'basemap-light']]);
    await shown(map);
    expect(map.sources).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });

  it('adds nothing with data saving on or with ?mapPicture=0', async () => {
    const saving = fakeMap();
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    await shown(saving);
    expect(saving.sources).toEqual({});
    delete navigator.connection;
    localStorage.setItem('xarxa_map_picture', '0');
    resetMapPictureSwitch();
    const off = fakeMap();
    await shown(off);
    expect(off.sources).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });
});
