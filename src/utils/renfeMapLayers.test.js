import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  RENFE_COLORS, CERCANIAS_RED, renfeShapesGeoJSON, renfeStationsGeoJSON, ensureRenfeLayers, RENFE_LAYER_IDS, renfeTapStation, renfeMapStations,
} from './renfeMapLayers';
import { TRAIN_PATH } from './renfeTrainShape';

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
