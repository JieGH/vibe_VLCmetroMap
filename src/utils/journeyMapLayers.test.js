import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  JOURNEY_SOURCE, ACTIVE_CLASS, ensureJourneyLayers, setJourneyData, setNetworkHidden,
  createJourneyMarkers, syncLiveFix, journeyPadding, frameInView, frameInPaddedView, fitJourneyFrame, removeJourneyOverlay,
} from './journeyMapLayers';

const markers = [];
vi.mock('maplibre-gl', () => ({
  Marker: vi.fn(function (opts) {
    this.opts = opts;
    this.setLngLat = vi.fn((c) => { this.lngLat = c; return this; });
    this.addTo = vi.fn().mockReturnThis();
    this.remove = vi.fn(() => { this.removed = true; });
    this.setOffset = vi.fn((o) => { this.offset = o; return this; });
    this.getElement = () => opts.element;
    markers.push(this);
  }),
  LngLatBounds: vi.fn(function (a, b) {
    this.pts = [a, b];
    this.extend = (p) => { this.pts.push(p); return this; };
  }),
}));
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
    createElement: () => ({ className: '', innerHTML: '', style: {}, offsetWidth: 60, offsetHeight: 20 }),
    querySelector: () => null,
    querySelectorAll: () => [],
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

  describe('markers', () => {
    // Stops 200 px apart on one row; the route runs between them.
    const built = {
      stops: [{ coord: [0, 0], sign: 'entry', legIndex: 0, mode: 'bus' }, { coord: [1, 0], sign: 'exit', legIndex: 0, mode: 'bus' }],
      badges: [{ coord: [0.5, 0], path: [[0, 0], [1, 0]], entry: [0, 0], lines: ['32', '40'], mode: 'bus', legIndex: 0 }],
      names: [{ coord: [1, 0], name: 'Pau <b>', legIndex: 0, mode: 'bus' }],
      dest: { coord: [2, 0], name: 'Colón' },
    };
    const mapOf = (scale = 200, { width = 800, height = 800, box = { left: 0, top: 0 }, dot = null } = {}) => ({
      ...fakeMap(),
      project: vi.fn(([x, y]) => ({ x: 100 + x * scale, y: 400 + y * scale })),
      getContainer: () => ({ getBoundingClientRect: () => ({ ...box, width, height }), querySelector: () => (dot ? { getBoundingClientRect: () => dot } : null) }),
    });
    const rect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
    const fixed = (...rects) => { document.querySelectorAll = () => rects.map((r) => ({ getBoundingClientRect: () => r })); };
    const by = (cls) => markers.filter((m) => m.opts.element.className === cls && !m.removed);
    const mount = (b = built, map = mapOf(), state = { view: 'detail' }) => {
      const ov = createJourneyMarkers(map, b);
      ov.place(state);
      return { ov, map };
    };

    it('creates a disc per stop group with signs sized in rem, a badge row with the lines, a name and the Destination pill', () => {
      mount();
      const discs = by('journey-disc');
      expect(discs).toHaveLength(2);
      expect(discs[0].opts.element.innerHTML).toMatch(/entry-sign/);
      expect(discs[1].opts.element.innerHTML).toMatch(/exit-sign/);
      expect(discs[0].opts.element.innerHTML).toContain('width:1.125rem');
      expect(by('journey-badges')[0].opts.element.innerHTML).toBe('badges:32,40');
      expect(by('journey-name')[0].opts.element.innerHTML).toBe('Pau &lt;b&gt;'); // escaped
      expect(by('journey-dest')[0].opts.element.innerHTML).toBe('Colón');
      expect(markers.every((m) => m.opts.anchor === 'center')).toBe(true);
    });

    it('regroups on every place: zoomed out two stops share a disc, zoomed in they part', () => {
      const map = mapOf(20); // stops 20 px apart
      const ov = createJourneyMarkers(map, built);
      ov.place({ view: 'detail' });
      expect(by('journey-disc')).toHaveLength(1);
      expect(by('journey-disc')[0].opts.element.innerHTML).toMatch(/entry-sign.*exit-sign/); // a tiny hop: entry then exit
      map.project.mockImplementation(([x]) => ({ x: 100 + x * 200, y: 400 }));
      ov.place({ view: 'detail' });
      expect(by('journey-disc')).toHaveLength(2);
    });

    it('a transfer is one transfer sign zoomed out, and an exit and an entry sign once the stops part', () => {
      const [a, b] = built.stops;
      const xfer = { ...built, stops: [{ ...a, coord: [-2, 0] }, { ...b, coord: [0, 0] }, { ...a, coord: [0.1, 0] }, { ...b, coord: [2, 0] }] };
      const map = mapOf(100); // the two middle stops are 10 px apart
      const ov = createJourneyMarkers(map, xfer);
      const signs = () => by('journey-disc').slice(-4).map((m) => [...m.opts.element.innerHTML.matchAll(/data-testid="(entry|exit|transfer)-sign"/g)].map((x) => x[1]).join('+'));
      ov.place({ view: 'detail' });
      expect(signs()).toEqual(['entry', 'transfer', 'exit']);
      map.project.mockImplementation(([x]) => ({ x: x * 1000, y: 400 }));
      markers.length = 0;
      ov.place({ view: 'detail' });
      expect(signs()).toEqual(['entry', 'exit', 'entry', 'exit']);
    });

    it('shows the badges on a long leg and hides them under 70 px on screen', () => {
      const map = mapOf(200);
      const { ov } = mount(built, map);
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('');
      map.project.mockImplementation(([x]) => ({ x: 100 + x * 60, y: 400 }));
      ov.place({ view: 'detail' });
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('hidden');
    });

    it('keeps a badge on a 90 px leg at scale 1 and hides it at scale 1.5 (70 px grows with the Font size)', () => {
      const short = { ...built, badges: [{ ...built.badges[0], path: [[0, 0], [0.45, 0]] }] }; // 90 px on screen
      mount(short);
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('');
      markers.length = 0;
      document.documentElement = { style: { getPropertyValue: () => '1.5' } };
      mount(short);
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('hidden');
    });

    it('hides a badge that would hit a disc', () => {
      const close = { ...built, stops: [built.stops[0], { ...built.stops[1], coord: [0.5, 0] }, built.stops[1]] }; // a disc under the mid point
      const map = mapOf(200);
      mount(close, map);
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('hidden');
    });

    it('a tiny hop on the current walk or board step keeps its line beside the entry disc, a ride step does not', () => {
      const hop = mapOf(30); // leg 30 px long: no badge on the route
      const ov = createJourneyMarkers(hop, built);
      ov.place({ view: 'trip', step: { legIndex: 0, kind: 'board' } });
      const badge = by('journey-badges')[0];
      expect(badge.lngLat).toEqual([0, 0]); // moved to the entry stop
      expect(badge.opts.element.style.visibility).toBe('');
      expect(badge.offset).not.toEqual([0, 0]); // beside the disc, not under it
      ov.place({ view: 'trip', step: { legIndex: 0, kind: 'ride' } });
      expect(badge.opts.element.style.visibility).toBe('hidden');
      ov.place({ view: 'detail' });
      expect(badge.opts.element.style.visibility).toBe('hidden');
    });

    it('on the board step the badge sits beside the entry disc while the middle of the ride is off screen', () => {
      const ov = createJourneyMarkers(mapOf(2000), built); // mid point at x = 1100, off a 390 px map
      ov.place({ view: 'trip', step: { legIndex: 0, kind: 'board' } });
      const badge = by('journey-badges')[0];
      expect(badge.lngLat).toEqual([0, 0]);
      expect(badge.opts.element.style.visibility).toBe('');
      ov.place({ view: 'trip', step: { legIndex: 0, kind: 'ride' } });
      expect(badge.lngLat).toEqual(built.badges[0].coord);
    });

    it('a walk step looks ahead to the next ride for the fallback', () => {
      const walkThenHop = { ...built, badges: [{ ...built.badges[0], legIndex: 1 }], stops: built.stops.map((x) => ({ ...x, legIndex: 1 })) };
      const ov = createJourneyMarkers(mapOf(30), walkThenHop);
      ov.place({ view: 'trip', step: { legIndex: 0, kind: 'walk' } });
      expect(by('journey-badges')[0].opts.element.style.visibility).toBe('');
    });

    it('keeps the labels clear of the fixed UI, measured relative to the map', () => {
      // The name sits above its stop at y ~ 400 - 36. The map starts at (10, 20) on the page; a chip covers that spot.
      const free = mount(built, mapOf(200));
      const aboveFree = by('journey-name')[0].offset;
      expect(aboveFree).toEqual([0, -36]);
      markers.length = 0;
      fixed(rect(290 + 10, 340 + 20, 350 + 10, 380 + 20));
      const map = mapOf(200, { box: { left: 10, top: 20 } });
      const ov = createJourneyMarkers(map, built);
      ov.place({ view: 'detail' });
      expect(by('journey-name')[0].offset).not.toEqual(aboveFree);
      free.ov.remove();
    });

    it('keeps clear of the blue dot', () => {
      fixed();
      mount(built, mapOf(200, { dot: rect(290, 360, 310, 380) }));
      expect(by('journey-name')[0].offset).not.toEqual([0, -36]);
    });

    it('takes the sheet at its target height in portrait', () => {
      document.querySelector = (sel) => (sel === 'aside' ? { getAttribute: () => null, getBoundingClientRect: () => rect(0, 790, 800, 800) } : null);
      globalThis.window.innerHeight = 800;
      // medium sheet: 460 px high, so it covers y > 340 and the stops at y 400 sit under it.
      const map = mapOf(200);
      mount(built, map, { view: 'detail', sheetSize: 'medium' });
      expect(by('journey-dest')[0].opts.element.style.visibility).toBe(''); // the Destination never hides
    });

    it('priority on a trip: the current leg name first; on detail the Destination first', () => {
      fixed();
      // Two names 4 px apart with room for one on the best side only.
      const two = { ...built, stops: [], badges: [], names: [{ coord: [1, 0], name: 'A', legIndex: 0, mode: 'bus' }, { coord: [1.02, 0], name: 'B', legIndex: 1, mode: 'bus' }], dest: { coord: [1.01, 0], name: 'D' } };
      const first = (ov, state) => { ov.place(state); return by('journey-name').map((m) => m.offset); };
      const trip = first(createJourneyMarkers(mapOf(200), two), { view: 'trip', step: { legIndex: 1, kind: 'ride' } });
      expect(trip[1]).toEqual([0, -36]); // B is the current leg's name: it gets the top spot
      markers.length = 0;
      const ov = createJourneyMarkers(mapOf(200), two);
      ov.place({ view: 'detail' });
      expect(by('journey-dest')[0].offset).toEqual([0, -36]); // the Destination first on detail
    });

    it('the Destination is never hidden while its stop is on screen', () => {
      fixed(rect(0, 0, 800, 800)); // everything covered
      mount(built, mapOf(200));
      expect(by('journey-dest')[0].opts.element.style.visibility).toBe('');
      expect(by('journey-name')[0].opts.element.style.visibility).toBe('hidden');
    });

    it('remove takes every marker off the map', () => {
      const { ov } = mount();
      ov.remove();
      expect(markers.every((m) => m.removed)).toBe(true);
    });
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
    // The side padding follows the Font size scale, clamped so a 320 px phone keeps 120 px of map.
    expect(journeyPadding({ landscape: false, width: 400, height: 800, sheetRect: { top: 440 }, scale: 1.5 })).toMatchObject({ left: 138, right: 138 });
    expect(journeyPadding({ landscape: false, width: 320, height: 800, sheetRect: { top: 440 }, scale: 1.5 })).toMatchObject({ left: 100, right: 100 });
    expect(journeyPadding({ landscape: false, width: 320, height: 800, sheetRect: { top: 440 }, scale: 1 })).toMatchObject({ left: 92, right: 92 });
    expect(journeyPadding({ landscape: false, width: 400, height: 800, sheetRect: { top: 440 }, scale: 0.9 })).toMatchObject({ left: 83 });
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
    expect(bottom('large')).toBe(Math.round(Math.min(h * 0.82, h - 106)) + 68);
    expect(bottom(undefined)).toBe(bottom('medium'));
  });

  it('fits the frame with absolute padding and skips an empty frame', () => {
    const map = fakeMap();
    fitJourneyFrame(map, [], { view: 'detail' });
    expect(map.fitBounds).not.toHaveBeenCalled();
    fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'trip' });
    const [, opts] = map.fitBounds.mock.calls[0];
    expect(opts).toMatchObject({ absolutePadding: true, maxZoom: 17, padding: { top: 96 } });
    expect(opts.duration).toBe(400);
    fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'detail', duration: 150 });
    expect(map.fitBounds.mock.calls[1][1].duration).toBe(150);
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

describe('frameInPaddedView', () => {
  // the map is the window: 400 x 800, a screen point is its own coordinate
  const map = { project: ([x, y]) => ({ x, y }), getContainer: () => ({ clientWidth: 400, clientHeight: 800 }) };
  beforeEach(() => { vi.stubGlobal('innerWidth', 400); vi.stubGlobal('innerHeight', 800); });
  afterEach(() => vi.unstubAllGlobals());

  it('is true when every point is clear of the search bar, the sides and the sheet', () => {
    expect(frameInPaddedView(map, [[200, 200], [150, 250]], { sheetSize: 'medium' })).toBe(true);
  });

  it('is false for a point that is on the map but under the sheet or the search bar, which getBounds would call in view', () => {
    expect(frameInPaddedView(map, [[200, 200], [200, 790]], { sheetSize: 'medium' })).toBe(false);
    expect(frameInPaddedView(map, [[200, 200], [200, 40]], { sheetSize: 'medium' })).toBe(false);
    expect(frameInPaddedView(map, [[200, 200], [20, 300]], { sheetSize: 'medium' })).toBe(false);
  });

  it('is false with nothing to judge', () => {
    expect(frameInPaddedView(map, [], {})).toBe(false);
    expect(frameInPaddedView({}, [[1, 1]], {})).toBe(false);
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
