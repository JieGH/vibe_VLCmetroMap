import { describe, it, expect, vi } from 'vitest';
import {
  paintLineDim,
  paintRenfeDim,
  renfeOpacityExpression,
  withMapLines,
  lineServesStation,
  lineOpacityExpression,
  dimmedVehicleOpacity,
  vehicleShouldPulse,
  DIM_FACTOR,
} from './lineDim';

const station = { properties: { name: 'Àngel Guimerà', lines: ['3', '5'] } };

describe('lineServesStation', () => {
  it('is true for a Line in the Station Chain', () => {
    expect(lineServesStation('3', station)).toBe(true);
  });

  it('is false for a Line not in the Station Chain', () => {
    expect(lineServesStation('1', station)).toBe(false);
  });

  it('compares Line ids as strings, tolerating numeric ids', () => {
    expect(lineServesStation(3, station)).toBe(true);
  });

  it('treats every Line as serving the Station when none is selected', () => {
    expect(lineServesStation('1', null)).toBe(true);
  });

  it('treats a Station with no lines as served by nothing', () => {
    expect(lineServesStation('1', { properties: { name: 'Isolated', lines: [] } })).toBe(false);
  });
});

describe('lineOpacityExpression', () => {
  it('returns the plain full opacity when no Station is selected', () => {
    expect(lineOpacityExpression(null, 1)).toBe(1);
  });

  it('returns unselectedOpacity when provided and no Station is selected', () => {
    expect(lineOpacityExpression(null, 1, 0.35)).toBe(0.35);
  });

  it('builds a case expression matching the Station Chain when a Station is selected', () => {
    const expr = lineOpacityExpression(station, 1);
    expect(expr).toEqual(['case', ['in', ['get', 'line'], ['literal', ['3', '5']]], 1, DIM_FACTOR]);
  });

  it('scales the dim branch relative to the given full opacity', () => {
    const expr = lineOpacityExpression(station, 0.35);
    expect(expr[3]).toBeCloseTo(0.35 * DIM_FACTOR);
  });

  it('uses unselectedOpacity for dimmed branch when specified', () => {
    const expr = lineOpacityExpression(station, 1, 0.35);
    expect(expr).toEqual(['case', ['in', ['get', 'line'], ['literal', ['3', '5']]], 1, 0.35 * DIM_FACTOR]);
  });
});

describe('dimmedVehicleOpacity', () => {
  it('leaves the base opacity untouched for a served Line', () => {
    expect(dimmedVehicleOpacity(0.8, '3', station)).toBe(0.8);
  });

  it('scales the base opacity down for an unserved Line', () => {
    expect(dimmedVehicleOpacity(0.8, '1', station)).toBeCloseTo(0.8 * DIM_FACTOR);
  });

  it('leaves the base opacity untouched when no Station is selected', () => {
    expect(dimmedVehicleOpacity(0.8, '1', null)).toBe(0.8);
  });
});

describe('vehicleShouldPulse', () => {
  it('never pulses with no Station selected, even when live', () => {
    expect(vehicleShouldPulse({ isLive: true, line: '3' }, null)).toBe(false);
  });

  it('pulses a live Vehicle on a Line serving the selected Station', () => {
    expect(vehicleShouldPulse({ isLive: true, line: '3' }, station)).toBe(true);
  });

  it('stays static for a live Vehicle on a Line not serving the selected Station', () => {
    expect(vehicleShouldPulse({ isLive: true, line: '1' }, station)).toBe(false);
  });

  it('never pulses a Simulated Train, selected Station or not', () => {
    expect(vehicleShouldPulse({ isLive: false, line: '3' }, station)).toBe(false);
    expect(vehicleShouldPulse({ isLive: false, line: '3' }, null)).toBe(false);
  });
});

describe('dimmedVehicleOpacity with an EMT stop selected (#114)', () => {
  it('fades every line, including ones a metro station would keep prominent', () => {
    expect(dimmedVehicleOpacity(1, '7', null, true)).toBeCloseTo(0.4, 5);
    expect(dimmedVehicleOpacity(1, '3', station, true)).toBeCloseTo(0.4, 5);
  });

  it('keeps Position Confidence: a faint train never gets brighter', () => {
    expect(dimmedVehicleOpacity(0.5, '7', null, true)).toBeLessThan(0.5);
    expect(dimmedVehicleOpacity(0.5, '7', null, true)).toBeLessThan(dimmedVehicleOpacity(1, '7', null, true));
  });

  it('metro-station selection is unchanged: served lines prominent, others dim', () => {
    expect(dimmedVehicleOpacity(0.8, '3', station, false)).toBe(0.8);
    expect(dimmedVehicleOpacity(0.8, '1', station, false)).toBeCloseTo(0.8 * DIM_FACTOR, 5);
  });

  it('with nothing selected nothing fades', () => {
    expect(dimmedVehicleOpacity(1, '7', null, false)).toBe(1);
  });
});

describe('withMapLines', () => {
  const raw = { properties: { name: 'Pl. Espanya', lines: ['3', '5'] } };
  const mapSt = { properties: { name: 'Pl. Espanya', lines: ['3', '5', '9'] } };

  it("lends a search-picked Station the map's merged Lines", () => {
    expect(withMapLines(raw, mapSt).properties.lines).toEqual(['3', '5', '9']);
  });

  it('keeps the same object when the Lines agree, and passes pins and unknowns through', () => {
    expect(withMapLines(mapSt, mapSt)).toBe(mapSt);
    const pin = { isPin: true, properties: { name: 'Map Ping', lines: [] } };
    expect(withMapLines(pin, mapSt)).toBe(pin);
    expect(withMapLines(raw, undefined)).toBe(raw);
  });
});

describe('paintLineDim (#143)', () => {
  const colon = { properties: { lines: ['3', '5', '7', '9'] } };
  const fakeMap = ({ styleLoaded, layers = ['metro-fill', 'metro-casing'] }) => {
    const idle = [];
    const map = {
      style: {},
      isStyleLoaded: () => styleLoaded,
      getLayer: (id) => (layers.includes(id) ? {} : undefined),
      setPaintProperty: vi.fn(),
      once: (event, fn) => { if (event === 'idle') idle.push(fn); },
    };
    return { map, idle };
  };

  it('paints the focused Station\'s Lines even while a source is still updating (isStyleLoaded false)', () => {
    const { map, idle } = fakeMap({ styleLoaded: false });
    expect(paintLineDim(map, () => colon)).toBe(true);
    const fill = map.setPaintProperty.mock.calls.find(([id]) => id === 'metro-fill');
    expect(fill[2]).toEqual(['case', ['in', ['get', 'line'], ['literal', ['3', '5', '7', '9']]], 1, 0.35 * 0.2]);
    expect(idle).toHaveLength(0);
  });

  it('waits for idle when the layers are not there yet, then paints the Station in focus by then', () => {
    const { map, idle } = fakeMap({ styleLoaded: false, layers: [] });
    let station = colon;
    expect(paintLineDim(map, () => station)).toBe(false);
    expect(map.setPaintProperty).not.toHaveBeenCalled();
    station = null; // the viewer closed the panel meanwhile
    map.getLayer = () => ({});
    idle.forEach((fn) => fn());
    const fill = map.setPaintProperty.mock.calls.find(([id]) => id === 'metro-fill');
    expect(fill[2]).toBe(0.35);
  });
});

describe('Renfe line highlight', () => {
  it('keeps the unselected look with nothing selected', () => {
    expect(renfeOpacityExpression({}, 1, 0.35)).toBe(0.35);
  });
  it('lights the lines of a selected Renfe station and dims the others', () => {
    expect(renfeOpacityExpression({ renfeLines: ['C1', 'C2'] }, 1, 0.35))
      .toEqual(['case', ['in', ['get', 'line'], ['literal', ['C1', 'C2']]], 1, 0.35 * 0.2]);
  });
  it('dims every Renfe line while a Metro station is selected', () => {
    expect(renfeOpacityExpression({ metroSelected: true }, 0.35, 0.15)).toBe(0.15 * 0.2);
  });
  it('paints renfe-fill and renfe-casing, and waits for idle when they are not there yet', () => {
    const calls = [];
    const idle = [];
    let ready = false;
    const map = { style: {}, getLayer: () => ready, setPaintProperty: (...a) => calls.push(a), once: (_, f) => idle.push(f) };
    expect(paintRenfeDim(map, () => ({ renfeLines: ['C3'] }))).toBe(false);
    ready = true;
    idle.forEach((f) => f());
    expect(calls.map((c) => c[0])).toEqual(['renfe-fill', 'renfe-casing']);
    expect(calls[1][2]).toEqual(['case', ['in', ['get', 'line'], ['literal', ['C3']]], 0.35, 0.15 * 0.2]);
  });
});
