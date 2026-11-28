import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  JOURNEY_SOURCE, ACTIVE_CLASS, LABEL_OFFSET_PX, ensureJourneyLayers, setJourneyData, setNetworkHidden,
  createJourneyLabelMarker, syncLiveFix, journeyPadding, frameInView, fitJourneyFrame, removeJourneyOverlay,
} from './journeyMapLayers';

const markers = [];
vi.mock('maplibre-gl', () => ({
  Marker: vi.fn(function (opts) {
    this.opts = opts;
    this.setLngLat = vi.fn((c) => { this.lngLat = c; return this; });
    this.addTo = vi.fn().mockReturnThis();
    this.remove = vi.fn();
    markers.push(this);
  }),
  LngLatBounds: vi.fn(function (a, b) {
    this.pts = [a, b];
    this.extend = (p) => { this.pts.push(p); return this; };
  }),
}));
vi.mock('../components/ModeMarks', () => ({ MetroMark: () => 'M', EmtMark: () => 'E' }));
vi.mock('../components/journey/journeyParts', () => ({ Badges: ({ leg }) => `badges:${leg.lines.join(',')}` }));

// Like MapLibre: addSource throws until the style is loaded; isStyleLoaded() is also false while tiles load.
const fakeMap = ({ styleLoaded = true, tilesLoading = false, layers = [] } = {}) => {
  const ids = new Set(layers);
  const sources = {};
  const classes = new Set();
  return {
    ids, sources, classes,
    isStyleLoaded: () => styleLoaded && !tilesLoading,
    getSource: (id) => sources[id],
    addSource: vi.fn((id) => { if (!styleLoaded) throw new Error('Style is not done loading'); sources[id] = { setData: vi.fn() }; }),
    removeSource: vi.fn((id) => { delete sources[id]; }),
    addLayer: vi.fn(({ id }) => ids.add(id)),
    removeLayer: vi.fn((id) => ids.delete(id)),
    getLayer: (id) => (ids.has(id) ? {} : undefined),
    setLayoutProperty: vi.fn(),
    fitBounds: vi.fn(),
    getContainer: () => ({
      classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
      querySelector: () => null,
    }),
  };
};

beforeEach(() => {
  markers.length = 0;
  globalThis.document = {
    createElement: () => ({ className: '', innerHTML: '' }),
    querySelector: () => null,
  };
  globalThis.window = { innerWidth: 400, innerHeight: 800 };
});
afterEach(() => { delete globalThis.document; delete globalThis.window; });

describe('journeyMapLayers', () => {
  it('adds the source and layers once, and waits for the style', () => {
    expect(ensureJourneyLayers(fakeMap({ styleLoaded: false }))).toBe(false);
    expect(ensureJourneyLayers(fakeMap({ tilesLoading: true }))).toBe(true); // tiles still loading must not block the route
    const map = fakeMap();
    expect(ensureJourneyLayers(map)).toBe(true);
    ensureJourneyLayers(map);
    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect(map.addLayer.mock.calls.map(([l]) => l.id)).toEqual(['journey-casing', 'journey-line', 'journey-dash', 'journey-dot-small', 'journey-dot-ring']);
  });

  it('draws solid and dashed lines and ring and small dots as features', () => {
    const map = fakeMap();
    setJourneyData(map, {
      lines: [{ coords: [[0, 0], [1, 1]], color: '#f00', dash: true }],
      dots: [{ coord: [0, 0], ring: true, color: '#f00' }, { coord: [1, 1], ring: false, color: '#f00' }],
    });
    const { features } = map.sources[JOURNEY_SOURCE].setData.mock.calls[0][0];
    expect(features.map((f) => f.properties)).toEqual([
      { k: 'line', color: '#f00', dash: 1 },
      { k: 'dot', color: '#f00', ring: 1 },
      { k: 'dot', color: '#f00', ring: 0 },
    ]);
  });

  it('hides the network layers and restores them', () => {
    const map = fakeMap({ layers: ['metro-casing', 'bus-routes-fill'] });
    setNetworkHidden(map, true);
    expect(map.classes.has(ACTIVE_CLASS)).toBe(true);
    expect(map.setLayoutProperty).toHaveBeenCalledWith('metro-casing', 'visibility', 'none');
    expect(map.setLayoutProperty).not.toHaveBeenCalledWith('metro-fill', expect.anything(), expect.anything());
    setNetworkHidden(map, false);
    expect(map.classes.has(ACTIVE_CLASS)).toBe(false);
    expect(map.setLayoutProperty).toHaveBeenCalledWith('bus-routes-fill', 'visibility', 'visible');
  });

  it('labels: EMT shows every line badge, Metro the mark and name, the Destination a bordered pill', () => {
    const map = fakeMap();
    const emt = createJourneyLabelMarker(map, { coord: [0, 0], role: 'board', mode: 'bus', lines: ['9', '10'] });
    expect(emt.opts.element.innerHTML).toBe('badges:9,10');
    expect(emt.opts.offset).toEqual([0, -LABEL_OFFSET_PX]);
    expect(emt.opts.anchor).toBe('bottom');
    const metro = createJourneyLabelMarker(map, { coord: [0, 0], role: 'board', mode: 'metro', name: 'Xàtiva' });
    expect(metro.opts.element.innerHTML).toBe('<span>Xàtiva</span>'.replace('<span>', 'M<span>'));
    const dest = createJourneyLabelMarker(map, { coord: [0, 0], role: 'dest', mode: null, name: 'A <b>' });
    expect(dest.opts.element.className).toContain('is-dest');
    expect(dest.opts.element.innerHTML).toBe('<span>A &lt;b&gt;</span>');
  });

  it('draws the live fix unless MapView shows its own dot, and removes it when the fix goes', () => {
    const map = fakeMap();
    const dot = syncLiveFix(map, null, [1, 2]);
    expect(dot.lngLat).toEqual([1, 2]);
    expect(syncLiveFix(map, dot, [3, 4])).toBe(dot);
    expect(syncLiveFix(map, dot, null)).toBeNull();
    expect(dot.remove).toHaveBeenCalled();
    const own = { ...map, getContainer: () => ({ querySelector: () => ({}) }) };
    expect(syncLiveFix(own, null, [1, 2])).toBeNull();
  });

  it('pads portrait by the sheet height + 68, landscape by the sheet width on the right', () => {
    expect(journeyPadding({ landscape: false, width: 400, height: 800, sheetRect: { top: 440 } })).toEqual({ top: 96, left: 92, right: 92, bottom: 360 + 68 });
    expect(journeyPadding({ landscape: true, width: 1200, height: 700, sheetRect: { left: 800 } })).toEqual({ top: 96, left: 92, right: 400 + 92, bottom: 68 });
    // The sheet's target height wins over its live rect, which is still animating from the list height.
    expect(journeyPadding({ landscape: false, width: 400, height: 800, sheetRect: { top: 100 }, sheetHeight: 360 })).toEqual({ top: 96, left: 92, right: 92, bottom: 360 + 68 });
  });

  it('pads the fit for the target size of the sheet: min 15%, medium 50% + 60 (max 400 + 60), large 82%', () => {
    const bottom = (sheetSize) => {
      const map = fakeMap();
      fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'detail', sheetSize });
      return map.fitBounds.mock.calls[0][1].padding.bottom;
    };
    const h = window.innerHeight;
    expect(bottom('min')).toBe(Math.round(h * 0.15) + 68);
    expect(bottom('medium')).toBe(Math.round(Math.min(h * 0.5, 400) + 60) + 68);
    expect(bottom('large')).toBe(Math.round(Math.min(h * 0.82, h - 84)) + 68);
    expect(bottom(undefined)).toBe(bottom('medium'));
  });

  it('fits the frame with absolute padding and skips an empty frame', () => {
    const map = fakeMap();
    fitJourneyFrame(map, [], { view: 'detail' });
    expect(map.fitBounds).not.toHaveBeenCalled();
    fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'trip' });
    const [, opts] = map.fitBounds.mock.calls[0];
    expect(opts).toMatchObject({ absolutePadding: true, maxZoom: 17, padding: { top: 96 } });
  });

  it('removes layers and source and restores the network', () => {
    const map = fakeMap({ layers: ['metro-fill'] });
    ensureJourneyLayers(map);
    setNetworkHidden(map, true);
    removeJourneyOverlay(map);
    expect(map.getSource(JOURNEY_SOURCE)).toBeUndefined();
    expect(map.getLayer('journey-line')).toBeUndefined();
    expect(map.classes.has(ACTIVE_CLASS)).toBe(false);
  });
});

describe('frameInView', () => {
  const map = { getBounds: () => ({ contains: ([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1 }) };
  it('is true only when every point is on screen', () => {
    expect(frameInView(map, [[0.2, 0.2], [0.8, 0.9]])).toBe(true);
    expect(frameInView(map, [[0.2, 0.2], [1.5, 0.5]])).toBe(false);
    expect(frameInView({}, [[0.2, 0.2]])).toBe(false);
  });
});
