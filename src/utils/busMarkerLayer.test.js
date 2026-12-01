// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createBusMarkerLayer } from './busMarkerLayer';
import { fixedObstacles } from './journeyMapLayers';

vi.mock('./journeyMapLayers', () => ({ ensureJourneyLayers: vi.fn(() => true), fixedObstacles: vi.fn(() => []) }));

// A straight street east, 0.01 deg of longitude (about 860 m); the stop is at its end.
const route = { shape: [[0, 39.45], [0.01, 39.45]], boardAlong: 800, stops: [], anchors: [[0, 0], [860, 8]], headsign: 'Vinalesa', line: '16' };

const makeMap = () => {
  const sources = new Map();
  const layers = [];
  const handlers = {};
  const container = document.createElement('div');
  document.body.appendChild(container);
  Object.defineProperty(container, 'clientWidth', { value: 390 });
  Object.defineProperty(container, 'clientHeight', { value: 800 });
  return {
    sources, layers, handlers, container,
    getContainer: () => container,
    getSource: (id) => sources.get(id),
    addSource: vi.fn((id, def) => { sources.set(id, { data: def.data, setData(d) { this.data = d; } }); }),
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: vi.fn((layer, before) => { const i = before ? layers.findIndex((l) => l.id === before) : -1; layers.splice(i < 0 ? layers.length : i, 0, layer); }),
    removeLayer: vi.fn((id) => { layers.splice(layers.findIndex((l) => l.id === id), 1); }),
    removeSource: vi.fn((id) => sources.delete(id)),
    project: vi.fn(([lng, lat]) => ({ x: lng * 10000, y: 400 - (lat - 39.45) * 1e5 })),
    on: (n, f) => { (handlers[n] ??= []).push(f); },
    off: (n, f) => { handlers[n] = (handlers[n] ?? []).filter((h) => h !== f); },
  };
};
const base = { route: { ...route }, line: '16', position: null, sheetSize: 'medium', label: 'Bus coming in 3 minutes', aria: 'Bus 16 to Vinalesa: Live position · 3 min' };
const frame = (kind, view, over = {}) => ({ ...base, est: { kind, along: view.along }, view: { stretch: null, faded: false, moving: false, ...view }, ...over });
const features = (map) => map.getSource('bus-marker-src').data.features;
const kinds = (map) => features(map).map((f) => f.properties.s).sort();

let map;
let layer;
beforeEach(() => { document.body.innerHTML = ''; map = makeMap(); layer = createBusMarkerLayer(map, { isDark: () => false }); map.layers.push({ id: 'journey-casing' }); });

describe('the approach line', () => {
  it('goes on its own source, under the journey line casing', () => {
    layer.draw(frame('disc', { along: 300 }));
    expect(map.getSource('bus-marker-src')).toBeTruthy();
    const ids = map.layers.map((l) => l.id);
    expect(ids.indexOf('bm-solid')).toBeLessThan(ids.indexOf('journey-casing'));
    expect(ids.slice(ids.indexOf('journey-casing'))).toEqual(['journey-casing']);
  });

  it.each([
    ['disc', ['case', 'solid']],
    ['dashed', ['dash']],
    ['last', ['dash']],
    ['hollow', ['dot']],
  ])('%s draws %j from the bus to the stop', (kind, expected) => {
    layer.draw(frame(kind, { along: 300 }));
    expect(kinds(map)).toEqual(expected);
    const main = features(map).find((f) => f.properties.s !== 'case');
    expect(main.geometry.coordinates[0][0]).toBeCloseTo(0.0035, 3);
    expect(main.geometry.coordinates.at(-1)[0]).toBeCloseTo(0.0093, 3);
  });

  it('a stretch is a wide faint band where the bus may be, then a thin line to the stop', () => {
    layer.draw(frame('stretch', { along: 400, stretch: [200, 600] }));
    expect(kinds(map)).toEqual(['stretch', 'thin']);
    const thin = features(map).find((f) => f.properties.s === 'thin');
    expect(thin.geometry.coordinates[0][0]).toBeCloseTo(600 / 86000, 3);
  });

  it('wine: #8E1B3A in light, #E8708C in dark; 40% when held for 20 s; the last known is faded', () => {
    layer.draw(frame('disc', { along: 300 }));
    expect(features(map).find((f) => f.properties.s === 'solid').properties).toMatchObject({ col: '#8E1B3A', op: 1 });
    layer.remove();
    map = makeMap(); map.layers.push({ id: 'journey-casing' });
    layer = createBusMarkerLayer(map, { isDark: () => true });
    layer.draw(frame('disc', { along: 300, faded: true }));
    expect(features(map).find((f) => f.properties.s === 'solid').properties).toMatchObject({ col: '#E8708C', op: 0.4 });
    layer.draw(frame('last', { along: 300 }));
    expect(features(map).find((f) => f.properties.s === 'dash').properties.op).toBe(0.5);
  });

  it('is empty with no position', () => {
    layer.draw(frame('disc', { along: 300 }));
    layer.draw({ ...base, est: { kind: 'none', along: null }, view: { along: null } });
    expect(features(map)).toEqual([]);
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(true);
  });
});

describe('the disc, the label and the text alternative', () => {
  it('shows the line on a disc, the label beside it, one role=img with one aria-label, all click-through', () => {
    layer.draw(frame('disc', { along: 300 }));
    const host = map.container.querySelector('.bus-marker');
    expect(host.getAttribute('role')).toBe('img');
    expect(host.getAttribute('aria-label')).toBe(base.aria);
    expect(host.style.pointerEvents).toBe('none');
    expect(map.container.querySelector('.bus-marker-disc').textContent).toBe('16');
    expect(map.container.querySelector('.bus-marker-label').textContent).toBe('Bus coming in 3 minutes');
    expect(host.querySelectorAll('[aria-label], [aria-live]')).toHaveLength(0);
  });

  it('the disc is hollow for the timetable, ringed for an estimate, faded for the last known', () => {
    const disc = () => map.container.querySelector('.bus-marker-disc');
    layer.draw(frame('hollow', { along: 300 })); expect(disc().className).toContain('hollow');
    layer.draw(frame('dashed', { along: 300 })); expect(disc().className).toContain('ring');
    layer.draw(frame('last', { along: 300 })); expect(disc().className).toMatch(/ring/); expect(disc().className).toMatch(/faded/);
    layer.draw(frame('disc', { along: 300 })); expect(disc().className).not.toMatch(/hollow|ring|faded/);
  });

  it('a stretch has no disc, only its label', () => {
    layer.draw(frame('stretch', { along: 400, stretch: [200, 600] }));
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(true);
    expect(map.container.querySelector('.bus-marker-label').hidden).toBe(false);
  });

  it('a held dot fades the disc, the label stays full', () => {
    layer.draw(frame('disc', { along: 300, faded: true }));
    expect(map.container.querySelector('.bus-marker').classList.contains('is-held')).toBe(true);
  });
});

describe('near the stop sign', () => {
  it('the disc steps aside with a leader, and keeps its side until clear', () => {
    const disc = () => map.container.querySelector('.bus-marker-disc').style.transform;
    const leader = () => map.container.querySelector('.bus-marker-leader').style.display;
    layer.draw(frame('disc', { along: 100 }));
    expect(leader()).toBe('none');
    const far = disc();
    layer.draw(frame('disc', { along: 790 })); // 10 m from the sign
    expect(leader()).not.toBe('none');
    const near = disc();
    expect(near).not.toBe(far);
    const y = (t) => Number(/,\s*(-?[\d.]+)px/.exec(t)[1]);
    const side = Math.sign(y(near) - 400);
    layer.draw(frame('disc', { along: 770 }));
    layer.draw(frame('disc', { along: 790 }));
    expect(Math.sign(y(disc()) - 400)).toBe(side);
  });
});

describe('a bus off the visible map', () => {
  // the stop sign at (200, 400); the street runs east, 100 000 px a degree: the bus 500 m before it is 580 px to the left
  const at = (x0 = 200) => map.project.mockImplementation(([lng, lat]) => ({ x: x0 + (lng - 0.0093) * 1e5, y: 400 - (lat - 39.45) * 1e5 }));
  const xy = (el) => { const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform); return [Number(x), Number(y)]; };
  const label = () => map.container.querySelector('.bus-marker-label');
  const rectOf = (el, w = 150, h = 22) => { const [l, t] = xy(el); return { l, t, r: l + w, b: t + h }; };
  const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const stub = (el, r) => { el.getBoundingClientRect = () => ({ left: r.l, right: r.r, top: r.t, bottom: r.b, width: r.r - r.l, height: r.b - r.t }); };

  it('hides the disc and its leader and puts the label at the stop sign, clear of the sign', () => {
    at();
    layer.draw(frame('disc', { along: 300 }));
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(true);
    expect(map.container.querySelector('.bus-marker-leader').style.display).toBe('none');
    expect(label().hidden).toBe(false);
    const box = rectOf(label(), 100, 22);
    expect(overlaps(box, { l: 180, r: 220, t: 380, b: 420 })).toBe(false);
    expect(Math.hypot(box.l + 50 - 200, box.t + 11 - 400)).toBeLessThan(200);
    expect(map.container.querySelector('.bus-marker').getAttribute('aria-label')).toBe(base.aria);
  });

  it('the same for a stretch whose middle is off the map', () => {
    at();
    layer.draw(frame('stretch', { along: 400, stretch: [200, 600] }));
    expect(label().hidden).toBe(false);
    expect(overlaps(rectOf(label(), 100, 22), { l: 180, r: 220, t: 380, b: 420 })).toBe(false);
  });

  it('with the stop off the map too, hides the label and keeps the text alternative', () => {
    at(-500);
    layer.draw(frame('disc', { along: 300 }));
    expect(label().hidden).toBe(true);
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(true);
    expect(map.container.querySelector('.bus-marker').getAttribute('aria-label')).toBe(base.aria);
  });

  it('shows the disc again when the bus comes back on the map', () => {
    at();
    layer.draw(frame('disc', { along: 300 }));
    layer.draw(frame('disc', { along: 790 }));
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(false);
  });

  it('a bus under the sheet counts as off the map', () => {
    at();
    const sheet = { l: 0, r: 390, t: 450, b: 800 };
    fixedObstacles.mockReturnValueOnce([sheet]);
    map.project.mockImplementation(([lng, lat]) => ({ x: 200 + (lng - 0.0093) * 1e5, y: lng > 0.005 ? 400 - (lat - 39.45) * 1e5 : 600 }));
    layer.draw(frame('disc', { along: 300 }));
    expect(map.container.querySelector('.bus-marker-disc').hidden).toBe(true);
  });

  it('the label never sits under the search bar, or over a line badge', () => {
    const bar = document.createElement('div'); bar.className = 'search-bar-container'; stub(bar, { l: 0, r: 390, t: 0, b: 140 }); document.body.appendChild(bar);
    const badge = document.createElement('div'); badge.className = 'journey-badges'; stub(badge, { l: 210, r: 330, t: 385, b: 415 }); document.body.appendChild(badge);
    at();
    layer.draw(frame('disc', { along: 300 }));
    const box = rectOf(label(), 150, 22);
    expect(overlaps(box, { l: 0, r: 390, t: 0, b: 140 })).toBe(false);
    expect(overlaps(box, { l: 210, r: 330, t: 385, b: 415 })).toBe(false);
    // and with the bus on the map just under the bar
    map.project.mockImplementation(([lng, lat]) => ({ x: 200 + (lng - 0.0093) * 1e5 * 0.001, y: 150 - (lat - 39.45) * 1e5 }));
    layer.draw(frame('disc', { along: 790 }));
    expect(overlaps(rectOf(label(), 150, 22), { l: 0, r: 390, t: 0, b: 140 })).toBe(false);
  });
});

describe('moving the map', () => {
  it('repositions on move with projections only: no layout read', () => {
    layer.draw(frame('disc', { along: 300 }));
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const before = map.container.querySelector('.bus-marker-disc').style.transform;
    map.project.mockImplementation(([lng, lat]) => ({ x: lng * 10000 + 50, y: 400 - (lat - 39.45) * 1e5 }));
    map.handlers.move.forEach((f) => f());
    expect(map.container.querySelector('.bus-marker-disc').style.transform).not.toBe(before);
    expect(rect).not.toHaveBeenCalled();
    rect.mockRestore();
  });
});

describe('style swaps and removal', () => {
  it('draws again after a style swap dropped the layers', () => {
    layer.draw(frame('disc', { along: 300 }));
    map.sources.clear(); map.layers.length = 0; map.layers.push({ id: 'journey-casing' });
    map.handlers['style.load'].forEach((f) => f());
    expect(map.getSource('bus-marker-src')).toBeTruthy();
    expect(kinds(map)).toEqual(['case', 'solid']);
  });

  it('removes layers, source, DOM and listeners; the journey layers stay', () => {
    layer.draw(frame('disc', { along: 300 }));
    layer.remove();
    expect(map.layers.map((l) => l.id)).toEqual(['journey-casing']);
    expect(map.getSource('bus-marker-src')).toBeUndefined();
    expect(map.container.querySelector('.bus-marker')).toBeNull();
    expect(Object.values(map.handlers).flat()).toHaveLength(0);
    expect(() => layer.draw(frame('disc', { along: 300 }))).not.toThrow(); // late call after removal does nothing
    expect(map.getSource('bus-marker-src')).toBeUndefined();
  });

  it('removal during a style swap does not throw', () => {
    layer.draw(frame('disc', { along: 300 }));
    map.getLayer = () => { throw new Error('Style is not done loading'); };
    expect(() => layer.remove()).not.toThrow();
  });
});
