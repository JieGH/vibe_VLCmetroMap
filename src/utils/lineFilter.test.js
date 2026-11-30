import { describe, it, expect, vi } from 'vitest';
import { applyLineFilter } from './lineFilter';

const ctx = () => ({
  lineFeatures: [{ properties: { line: '1' }, geometry: { coordinates: [[0, 0]] } }, { properties: { line: '2' }, geometry: { coordinates: [[0, 0]] } }],
  returnLegFeatures: [],
  lineRenderConfig: {},
});

// Like MapLibre: isStyleLoaded() is false while tiles load; layers exist only once the style is in.
const fakeMap = ({ layers = false, tiles = false } = {}) => {
  const handlers = {};
  const m = {
    style: {}, hasLayers: layers,
    isStyleLoaded: () => !tiles && m.hasLayers,
    getLayer: () => (m.hasLayers ? {} : undefined),
    getSource: () => ({ setData: vi.fn() }),
    setFilter: vi.fn(),
    once: vi.fn((ev, cb) => { handlers[ev] = cb; }),
    off: vi.fn((ev) => { delete handlers[ev]; }),
    fire: (ev) => { const cb = handlers[ev]; delete handlers[ev]; cb?.(); },
  };
  return m;
};

describe('applyLineFilter', () => {
  it('applies while tiles still load', () => {
    const map = fakeMap({ layers: true, tiles: true });
    expect(applyLineFilter(map, ['1'], ctx())).toBe(true);
    expect(map.setFilter).toHaveBeenCalledTimes(2);
  });

  it('keeps the latest filter and applies it once the style loads', () => {
    const map = fakeMap();
    applyLineFilter(map, ['1'], ctx());
    applyLineFilter(map, ['2'], ctx());
    expect(map.once).toHaveBeenCalledTimes(1);
    map.hasLayers = true;
    map.fire('style.load');
    expect(map.setFilter).toHaveBeenLastCalledWith('metro-casing', ['any', ['==', ['get', 'line'], '2']]);
  });

  it('drops the pending listener after a direct apply and never retries forever', () => {
    const map = fakeMap();
    applyLineFilter(map, ['1'], ctx());
    map.hasLayers = true;
    applyLineFilter(map, ['1'], ctx());
    expect(map.off).toHaveBeenCalledWith('style.load', expect.any(Function));
    const m2 = fakeMap();
    applyLineFilter(m2, ['1'], ctx());
    m2.fire('style.load');
    expect(m2.once).toHaveBeenCalledTimes(1);
  });

  it('does nothing after the map was removed', () => {
    const map = fakeMap();
    applyLineFilter(map, ['1'], ctx());
    map.hasLayers = true;
    map.style = undefined;
    map.fire('style.load');
    expect(map.setFilter).not.toHaveBeenCalled();
  });
});
