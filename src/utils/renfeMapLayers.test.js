import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  RENFE_COLORS, CERCANIAS_RED, renfeShapesGeoJSON, renfeStationsGeoJSON, ensureRenfeLayers, RENFE_LAYER_IDS, renfeTapStation, renfeMapStations, setRenfeSelected, OPERATOR_BLOCK_ZOOM,
} from './renfeMapLayers';
import { TRAIN_PATH } from './renfeTrainShape';
import { setNetworkHidden } from './journeyMapLayers';
import { buildVectorLabels } from './mapStyle';

const shapes = {
  '40_C1': { line: 'C1', coords: [[0, 1], [1, 2]] },
  '40_C1_INV': { line: 'C1', coords: [[1, 2], [0, 1]] },
  '40_C5': { line: 'C5', coords: [[0, 1], [2, 3]] },
};
const stations = [
  { id: 'renfe:65000', name: 'Valencia-Nord', lat: 39.46, lon: -0.37, lines: ['C1', 'C5'] },
  { id: 'renfe:65001', name: 'Xirivella', lat: 39.47, lon: -0.43, lines: ['C1'] },
];

const fakeMap = ({ ready = true, layers = ['metro-casing'] } = {}) => {
  const layerDefs = {}; const have = new Set(layers); const sources = new Set(); const images = new Set(); const added = [];
  return {
    isStyleLoaded: () => ready,
    getContainer: () => ({ classList: { contains: () => false } }),
    getLayer: (id) => have.has(id), getSource: (id) => sources.has(id),
    hasImage: (id) => images.has(id), addImage: vi.fn((id) => images.add(id)),
    addSource: vi.fn((id) => sources.add(id)),
    addLayer: vi.fn((layer, before) => { have.add(layer.id); added.push([layer.id, before]); layerDefs[layer.id] = layer; }),
    added, layerDefs,
  };
};

describe('Renfe line colours', () => {
  it('are the ones on Renfe\'s official map', () => {
    expect(RENFE_COLORS).toEqual({ C1: '#5EAFE4', C2: '#F8C431', C3: '#813380', C5: '#00934B', C6: '#27317C' });
  });
});

describe('Renfe features', () => {
  it('draws each track once, in its line colour (the INV twin is the same track)', () => {
    const fc = renfeShapesGeoJSON(shapes);
    expect(fc.features.map((f) => f.properties.line)).toEqual(['C1', 'C5']);
    expect(fc.features[0].properties.color).toBe(RENFE_COLORS.C1);
    expect(fc.features[0].geometry).toEqual({ type: 'LineString', coordinates: [[0, 1], [1, 2]] });
  });

  it('makes one point per Renfe Station, [lon, lat], coloured by its first line', () => {
    const fc = renfeStationsGeoJSON(stations);
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].geometry.coordinates).toEqual([-0.37, 39.46]);
    expect(fc.features[0].properties).toMatchObject({ id: 'renfe:65000', name: 'Valencia-Nord', color: RENFE_COLORS.C1 });
  });

  it('draws a Regional-only station (no lines) in Cercanias red with an empty lines property', () => {
    const [f] = renfeStationsGeoJSON([{ id: 'renfe:67200', name: 'Teruel', lat: 40.35, lon: -1.1, lines: [] }]).features;
    expect(f.properties).toMatchObject({ lines: '', color: CERCANIAS_RED });
  });
});

describe('ensureRenfeLayers', () => {
  it('puts the tracks directly beneath the Metro lines and the stations on top', () => {
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations });
    expect(map.added.map(([id]) => id)).toEqual(RENFE_LAYER_IDS);
    expect(map.added.find(([id]) => id === 'renfe-casing')[1]).toBe('metro-casing');
    expect(map.added.find(([id]) => id === 'renfe-fill')[1]).toBe('metro-casing');
    expect(map.added.find(([id]) => id === 'renfe-stations')[1]).toBeUndefined();
  });

  it('draws as a peer under the Metro: same opacity as the Metro, and stations that do not hide labels', () => {
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations });
    expect(map.layerDefs['renfe-casing'].paint['line-opacity']).toBe(0.15);
    expect(map.layerDefs['renfe-fill'].paint['line-opacity']).toBe(0.35);
    expect(map.layerDefs['renfe-stations'].layout['icon-ignore-placement']).toBe(true);
  });

  it('adds nothing twice, and nothing while the style is loading', () => {
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations });
    ensureRenfeLayers(map, { shapes, stations });
    expect(map.addLayer).toHaveBeenCalledTimes(RENFE_LAYER_IDS.length);
    const busy = fakeMap({ ready: false });
    ensureRenfeLayers(busy, { shapes, stations });
    expect(busy.addLayer).not.toHaveBeenCalled();
  });
});

describe('the station image (#281)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is the shared train shape on white, with no letter drawn', () => {
    const ctx = { beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), translate: vi.fn(), scale: vi.fn(), fillText: vi.fn(), getImageData: vi.fn(() => 'pixels') };
    const paths = [];
    vi.stubGlobal('Path2D', class { constructor(d) { paths.push(d); } });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations });
    expect(paths).toEqual([TRAIN_PATH]);
    expect(ctx.fillText).not.toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalledWith(expect.anything(), 'evenodd');
    expect(map.addImage).toHaveBeenCalledWith('renfe-station', 'pixels', { pixelRatio: 2 });
  });
});

describe('renfeTapStation (#268)', () => {
  const sorolla = { id: 'renfe:03216', name: 'Sorolla', lines: '', allTrains: true };
  const teruel = { id: 'renfe:67200', name: 'Teruel', lines: '' };
  const nord = { id: 'renfe:65000', name: 'Nord', lines: 'C1,C2', allTrains: true };
  const at = [-0.38, 39.46];
  it('opens an all-trains station with no lines only when the switch is on, with an empty line list', () => {
    expect(renfeTapStation(sorolla, at, true)).toEqual({ id: 'renfe:03216', name: 'Sorolla', lines: [], allTrains: true, coordinates: at });
    expect(renfeTapStation(sorolla, at, false)).toBeNull();
  });
  it('keeps a Regional-only station map-only, and a Cercanias station opening as before', () => {
    expect(renfeTapStation(teruel, at, true)).toBeNull();
    expect(renfeTapStation(nord, at, false)).toMatchObject({ lines: ['C1', 'C2'], allTrains: true }); // the board needs the flag (#269)
  });
  it('hides an all-trains station with no lines until the switch is on', () => {
    const list = [{ id: 'renfe:03216', lines: [], allTrains: true }, { id: 'renfe:67200', lines: [] }, { id: 'renfe:65000', lines: ['C1'], allTrains: true }];
    expect(renfeMapStations(list, false).map((s) => s.id)).toEqual(['renfe:67200', 'renfe:65000']);
    expect(renfeMapStations(list, true)).toHaveLength(3);
  });
  it('carries the allTrains flag into the map features', () => {
    const fc = renfeStationsGeoJSON([{ id: 'renfe:03216', name: 'S', lat: 1, lon: 2, lines: [], allTrains: true }]);
    expect(fc.features[0].properties.allTrains).toBe(true);
  });
});

describe('the operator block at a high-speed station (#282)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const sorolla = { id: 'renfe:03216', name: 'València-Joaquín Sorolla', lat: 39.46, lon: -0.38, lines: [], allTrains: true };
  const nord = { id: 'renfe:65000', name: 'València-Estació del Nord', lat: 39.4669, lon: -0.3772, lines: ['C1'], allTrains: true };

  it('marks only an all-trains station with no Cercanias line as high-speed', () => {
    const flags = renfeStationsGeoJSON([sorolla, nord, stations[0]]).features.map((f) => f.properties.highSpeed);
    expect(flags).toEqual([true, false, false]);
  });

  it('adds the block and its outline above the stations; the block and the train icon split exactly at the zoom, so never both and never neither', () => {
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations: [sorolla, nord] });
    expect(map.added.map(([id]) => id).slice(-2)).toEqual(['renfe-operators', 'renfe-operators-selected']);
    const { layerDefs: l } = map;
    expect(l['renfe-operators'].minzoom).toBe(OPERATOR_BLOCK_ZOOM);
    expect(l['renfe-operators'].filter).toEqual(['==', ['get', 'highSpeed'], true]);
    expect(l['renfe-stations-hs'].maxzoom).toBe(OPERATOR_BLOCK_ZOOM); // maxzoom is exclusive, minzoom inclusive: no gap, no overlap
    expect(l['renfe-stations-hs'].filter).toEqual(['get', 'highSpeed']);
    expect(l['renfe-stations'].filter).toEqual(['!', ['get', 'highSpeed']]); // every other station is as before
    expect(l['renfe-stations'].maxzoom).toBeUndefined();
  });

  it('selects through the circle ring and the block ring together', () => {
    const filters = {};
    const map = { getLayer: () => true, setFilter: (id, f) => { filters[id] = f; } };
    setRenfeSelected(map, 'renfe:03216');
    expect(filters['renfe-stations-selected']).toEqual(['==', ['get', 'id'], 'renfe:03216']);
    // the block outline is for a high-speed station only: the source holds every station, and a ring-only station must not get it
    expect(filters['renfe-operators-selected']).toEqual(['all', ['==', ['get', 'id'], 'renfe:03216'], ['==', ['get', 'highSpeed'], true]]);
  });

  it('hides and returns with the other network layers during a Journey', () => {
    const set = vi.fn();
    const map = { getContainer: () => ({ classList: { toggle: () => {} } }), getLayer: () => true, setLayoutProperty: set };
    setNetworkHidden(map, true);
    expect(set).toHaveBeenCalledWith('renfe-operators', 'visibility', 'none');
    expect(set).toHaveBeenCalledWith('renfe-operators-selected', 'visibility', 'none');
    RENFE_LAYER_IDS.forEach((id) => expect(set).toHaveBeenCalledWith(id, 'visibility', 'none'));
  });

  it('draws one tag per operator, stacked, in the board colours, white text, no logo, and adds the image per theme', () => {
    const fills = []; const texts = [];
    const ctx = { scale() {}, translate() {}, save() {}, restore() {}, beginPath() {}, roundRect() {}, fill() {}, clip() {}, stroke() {}, fillRect() { fills.push(this.fillStyle); },
      fillText(t) { texts.push([t, this.fillStyle]); }, strokeText() {}, measureText: (t) => ({ width: t.length * 6 }), getImageData: () => 'pixels' };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }), documentElement: {}, fonts: { check: () => true } });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => 'Overpass' }));
    vi.stubGlobal('Path2D', class {});
    const map = fakeMap();
    ensureRenfeLayers(map, { shapes, stations: [sorolla], dark: true });
    expect(fills).toEqual(['#5B064B', '#E20613', '#E50A70']); // ADR-0024
    expect(texts.filter(([t]) => ['Renfe', 'Iryo', 'Ouigo'].includes(t)).map(([, f]) => f)).toEqual(['#ffffff', '#ffffff', '#ffffff']);
    expect(texts.map(([t]) => t).slice(0, 3)).toEqual(['Renfe', 'Iryo', 'Ouigo']); // top to bottom
    expect(texts.map(([t]) => t)).toContain('València Joaquín Sorolla');
    expect(map.addImage).toHaveBeenCalledWith('renfe-operators-dark', 'pixels', { pixelRatio: 3 });
    expect(map.layerDefs['renfe-operators'].layout['icon-image']).toBe('renfe-operators-dark');
  });

  it('a late app font redraws the block at its new width and moves the offset; only the first family is loaded', async () => {
    let letter = 6;
    const ctx = { scale() {}, translate() {}, save() {}, restore() {}, beginPath() {}, roundRect() {}, fill() {}, clip() {}, stroke() {}, fillRect() {},
      fillText() {}, strokeText() {}, measureText: (t) => ({ width: t.length * letter }), getImageData: () => 'pixels' };
    const load = vi.fn(async () => { letter = 8; });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }), documentElement: {}, fonts: { check: () => false, load } });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => "'Overpass', 'Overpass Fallback', system-ui" }));
    vi.stubGlobal('Path2D', class {});
    const images = new Set();
    const map = { ...fakeMap(), hasImage: (id) => images.has(id), addImage: vi.fn((id) => { if (images.has(id)) throw new Error('exists'); images.add(id); }), removeImage: (id) => images.delete(id), setLayoutProperty: vi.fn() };
    ensureRenfeLayers(map, { shapes, stations: [sorolla], dark: true });
    await vi.waitFor(() => expect(map.setLayoutProperty).toHaveBeenCalledWith('renfe-operators', 'icon-offset', [-33, 0]));
    expect(load).toHaveBeenCalledWith("700 11px 'Overpass'");
    expect(map.addImage.mock.calls.filter(([id]) => id === 'renfe-operators-dark')).toHaveLength(2);
  });

  it('leaves the basemap name of the station out from the zoom, so the name shows once', () => {
    for (const flavour of ['white', 'dark']) {
      const pois = buildVectorLabels(flavour).filter((l) => l.id.startsWith('pois'));
      expect(pois.map((l) => [l.id, l.minzoom, l.maxzoom])).toEqual([['pois', undefined, OPERATOR_BLOCK_ZOOM], ['pois-with-block', OPERATOR_BLOCK_ZOOM, undefined]]);
      expect(JSON.stringify(pois[1].filter)).toContain('València Joaquín Sorolla');
      expect(JSON.stringify(pois[0].filter)).not.toContain('València Joaquín Sorolla');
    }
  });
});
