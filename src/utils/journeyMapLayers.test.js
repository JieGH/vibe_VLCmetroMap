import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  JOURNEY_SOURCE, ACTIVE_CLASS, ensureJourneyLayers, setJourneyData, setNetworkHidden,
  createJourneyMarkers, syncLiveFix, journeyPadding, frameInView, frameInPaddedView, fitJourneyFrame, removeJourneyOverlay,
} from './journeyMapLayers';
import { walkColor } from '../services/journeyPlanner/journeyOverlay';
import { buildVectorNoLabels, OVERRIDES } from './mapStyle';
import { contrastRatio } from './readableText';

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
      clientWidth: 400, clientHeight: 800,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 800, width: 400, height: 800 }),
    }),
  };
};

beforeEach(() => {
  markers.length = 0;
  globalThis.document = {
    documentElement: { getAttribute: () => 'light', style: { getPropertyValue: () => '' } },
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

  it('draws the walk line in its light colour in the dark theme only, at 3:1 or more on ground, parks and streets (#458)', () => {
    const dashColour = (theme) => {
      document.documentElement = { getAttribute: () => theme };
      const map = fakeMap(); ensureJourneyLayers(map);
      return map.addLayer.mock.calls.map(([l]) => l).find((l) => l.id === 'journey-dash').paint['line-color'];
    };
    expect(dashColour('light')).toEqual(['get', 'color']);
    expect(dashColour('dark')).toBe(walkColor(true));
    for (const [dark, flavour] of [[true, 'dark'], [false, 'white']]) {
      const { park_a, major, minor_b } = OVERRIDES[flavour];
      const land = buildVectorNoLabels(flavour).find((l) => l.id === 'earth').paint['fill-color'];
      for (const c of [land, park_a, major, minor_b]) expect(contrastRatio(walkColor(dark), c), `${flavour} ${c}`).toBeGreaterThanOrEqual(3);
    }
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

    it('creates a disc per stop group with signs sized in rem, a badge row with the lines, and a name, and no Destination pill', () => {
      mount();
      const discs = by('journey-disc');
      expect(discs).toHaveLength(2);
      expect(discs[0].opts.element.innerHTML).toMatch(/entry-sign/);
      expect(discs[1].opts.element.innerHTML).toMatch(/exit-sign/);
      expect(discs[0].opts.element.innerHTML).toContain('width:1.125rem');
      expect(by('journey-badges')[0].opts.element.innerHTML).toBe('badges:32,40');
      expect(by('journey-name')[0].opts.element.innerHTML).toBe('Pau &lt;b&gt;'); // escaped
      expect(by('journey-dest')).toHaveLength(0); // the owner dropped the destination box: the sheet names it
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
      expect(by('journey-name')[0].opts.element.style.visibility).toBe('hidden'); // under the sheet, so no room
    });

    it('priority on a trip: the current leg name first', () => {
      fixed();
      // Two names 4 px apart with room for one on the best side only.
      const two = { ...built, stops: [], badges: [], names: [{ coord: [1, 0], name: 'A', legIndex: 0, mode: 'bus' }, { coord: [1.02, 0], name: 'B', legIndex: 1, mode: 'bus' }] };
      const ov = createJourneyMarkers(mapOf(200), two);
      ov.place({ view: 'trip', step: { legIndex: 1, kind: 'ride' } });
      expect(by('journey-name').map((m) => m.offset)[1]).toEqual([0, -36]); // B is the current leg's name: it gets the top spot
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

  it('pads each edge by the measured rect on it: the bar on top, the sheet and the locate button below, a tall one beside', () => {
    const bar = { k: 'bar', l: 12, r: 388, t: 80, b: 132 }; // Android with a 46 px inset: the bar is lower than a constant would say
    const sheet = { k: 'sheet', l: 0, r: 400, t: 440, b: 800 };
    const locate = { k: 'locate', l: 330, r: 380, t: 380, b: 430 };
    expect(journeyPadding({ width: 400, height: 800, rects: [bar, sheet, locate], scale: 1 })).toEqual({ top: 132 + 22, left: 40, right: 40, bottom: 800 - 380 + 20 });
    expect(journeyPadding({ width: 400, height: 800, rects: [bar, sheet], scale: 1 }).bottom).toBe(360 + 20);
    // Landscape: the sheet is a tall rect on the right, a sidebar a tall one on the left.
    expect(journeyPadding({ width: 1200, height: 700, rects: [{ k: 'panel', l: 800, r: 1200, t: 0, b: 700 }], scale: 1 })).toMatchObject({ right: 400 + 40, bottom: 20 });
    expect(journeyPadding({ width: 1200, height: 700, rects: [{ k: 'sidebar', l: 20, r: 440, t: 20, b: 680 }], scale: 1 })).toMatchObject({ left: 452 });
  });

  it('the side padding follows the Font size scale, clamped so a 320 px phone keeps 120 px of map', () => {
    expect(journeyPadding({ width: 400, height: 800, scale: 1.5 })).toMatchObject({ left: 60, right: 60 });
    expect(journeyPadding({ width: 200, height: 800, scale: 1.5 })).toMatchObject({ left: 40, right: 40 });
    expect(journeyPadding({ width: 400, height: 800, scale: 0.9 })).toMatchObject({ left: 36 });
  });

  it('keeps 120 px of map high: the locate button gives way before the sheet does', () => {
    const sheet = { k: 'sheet', l: 0, r: 320, t: 400, b: 568 };
    const locate = { k: 'locate', l: 260, r: 310, t: 200, b: 250 }; // far above the sheet: padding for it would leave under 120 px
    const pad = journeyPadding({ width: 320, height: 568, rects: [{ k: 'bar', l: 12, r: 308, t: 30, b: 82 }, sheet, locate], scale: 1 });
    expect(pad.bottom).toBe(568 - 104 - 120);
    expect(pad.bottom).toBeGreaterThanOrEqual(568 - 400 + 20);
  });

  it('pads the fit for the target size of the sheet: min 15%, medium 50% + 60 (max 400 + 60), large 82%', () => {
    const bottom = (sheetSize) => {
      const map = fakeMap();
      document.querySelector = (sel) => (sel === 'aside' ? { getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, top: 500, right: 400, bottom: 800, width: 400, height: 300 }) } : null);
      fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'detail', sheetSize });
      return map.fitBounds.mock.calls[0][1].padding.bottom;
    };
    const h = window.innerHeight;
    expect(bottom('min')).toBe(Math.round(h * 0.15 + 12) + 20);
    expect(bottom('medium')).toBe(Math.round(Math.min(h * 0.5, 400) + 72) + 20);
    expect(bottom('large')).toBe(Math.round(Math.min(h * 0.82 + 12, h - 128)) + 20);
    expect(bottom(undefined)).toBe(bottom('medium'));
  });

  it('fits the frame with absolute padding and skips an empty frame', () => {
    const map = fakeMap();
    fitJourneyFrame(map, [], { view: 'detail' });
    expect(map.fitBounds).not.toHaveBeenCalled();
    fitJourneyFrame(map, [[0, 0], [1, 1]], { view: 'trip' });
    const [, opts] = map.fitBounds.mock.calls[0];
    expect(opts).toMatchObject({ absolutePadding: true, maxZoom: 17, padding: { top: 22 } });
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
  const bar = { left: 12, right: 388, top: 74, bottom: 126, width: 376, height: 52 }; // measured, not a constant
  const map = { project: ([x, y]) => ({ x, y }), getContainer: () => ({ clientWidth: 400, clientHeight: 800, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }) }) };
  beforeEach(() => { vi.stubGlobal('innerWidth', 400); vi.stubGlobal('innerHeight', 800); document.querySelector = (sel) => (sel === 'aside' ? { getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, top: 500, right: 400, bottom: 800, width: 400, height: 300 }) } : null); document.querySelectorAll = (sel) => (sel.includes('search-field') ? [{ getBoundingClientRect: () => bar }] : []); });
  afterEach(() => vi.unstubAllGlobals());

  it('is true when every point is clear of the search bar, the sides and the sheet', () => {
    expect(frameInPaddedView(map, [[200, 200], [150, 250]], { sheetSize: 'medium' })).toBe(true);
  });

  it('is false for a point that is on the map but under the sheet or the search bar, which getBounds would call in view', () => {
    expect(frameInPaddedView(map, [[200, 200], [200, 790]], { sheetSize: 'medium' })).toBe(false);
    expect(frameInPaddedView(map, [[200, 200], [200, 110]], { sheetSize: 'medium' })).toBe(false); // under the bar's lower edge (126) plus the gap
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
