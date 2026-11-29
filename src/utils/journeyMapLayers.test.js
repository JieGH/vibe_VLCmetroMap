import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  JOURNEY_SOURCE, ACTIVE_CLASS, LABEL_OFFSET_PX, ensureJourneyLayers, setJourneyData, setNetworkHidden,
  createJourneyLabelMarker, placeJourneyLabels, syncLiveFix, journeyPadding, frameInView, fitJourneyFrame, removeJourneyOverlay,
} from './journeyMapLayers';

const markers = [];
vi.mock('maplibre-gl', () => ({
  Marker: vi.fn(function (opts) {
    this.opts = opts;
    this.setLngLat = vi.fn((c) => { this.lngLat = c; return this; });
    this.addTo = vi.fn().mockReturnThis();
    this.remove = vi.fn();
    this.setOffset = vi.fn((o) => { this.offset = o; return this; });
    this.getElement = () => opts.element;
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

  it('labels: one pill per label with signs, mark, name and every line badge', () => {
    const map = fakeMap();
    const html = (l) => createJourneyLabelMarker(map, { coord: [0, 0], ...l }).opts.element.innerHTML;
    const bus = createJourneyLabelMarker(map, { coord: [0, 0], role: 'board', mode: 'bus', lines: ['9', '10'], signs: ['entry'] });
    expect(bus.opts.element.className).toBe('journey-label-pill');
    expect(bus.opts.element.innerHTML).toMatch(/^<svg data-testid="entry-sign".*<\/svg>E<span class="journey-label-body">badges:9,10<\/span>$/);
    expect(bus.opts.offset).toEqual([0, -LABEL_OFFSET_PX]);
    expect(bus.opts.anchor).toBe('center');
    expect(html({ role: 'board', mode: 'metro', name: 'Xàtiva', signs: ['entry'] })).toContain('M<span class="journey-label-body"><span class="journey-label-name">Xàtiva</span></span>');
    const both = html({ role: 'transfer', mode: 'bus', name: 'Pau', lines: ['9'], signs: ['exit', 'entry'] });
    expect(both.indexOf('exit-sign')).toBeLessThan(both.indexOf('entry-sign'));
    expect(both).toContain('<span class="journey-label-name">Pau</span>badges:9');
    const dest = createJourneyLabelMarker(map, { coord: [0, 0], role: 'dest', mode: null, name: 'A <b>' });
    expect(dest.opts.element.className).toContain('is-dest');
    expect(dest.opts.element.innerHTML).toBe('<span class="journey-label-body"><span class="journey-label-name">A &lt;b&gt;</span></span>');
    expect(html({ role: 'dest', mode: 'metro', name: 'Colón', signs: ['exit'] })).toContain('exit-sign');
  });

  it('placeJourneyLabels moves each pill clear of the others, hides one that fits nowhere and shows it on a later zoom', () => {
    const at = { x: 200, y: 400 };
    const map = { ...fakeMap(), project: vi.fn(() => at), getContainer: () => ({ clientWidth: 400, clientHeight: 800, classList: { toggle() {} }, querySelector: () => null }) };
    const mk = (id) => {
      const m = createJourneyLabelMarker(map, { coord: [id, 0], role: 'transfer', mode: 'metro', name: id, signs: ['entry'] });
      Object.assign(m.opts.element, { offsetWidth: 80, offsetHeight: 20, style: {} });
      return m;
    };
    const labels = [0, 1, 2, 3, 4].map((id) => ({ coord: [id, 0], role: 'transfer', signs: ['entry'] }));
    const ms = labels.map((l) => mk(l.coord[0]));
    placeJourneyLabels(map, ms, labels);
    expect(ms[0].offset).toEqual([0, -30]); // the first one above
    expect(ms[1].offset).toEqual([0, 30]); // the next below
    expect(ms.map((m) => m.opts.element.style.visibility)).toEqual(['', '', '', '', 'hidden']);
    // zoom in: the stops spread out and the hidden label returns
    map.project.mockImplementation(([x]) => ({ x: 40 + x * 90, y: 400 }));
    placeJourneyLabels(map, ms, labels);
    expect(ms.map((m) => m.opts.element.style.visibility)).toEqual(['', '', '', '', '']);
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
