import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createFeederStopMarker, createBusStopNodeMarker, createLiveBusMarker, ensureBusLayers, syncOnTurn } from './busMapLayers';

vi.mock('maplibre-gl', () => ({
  Marker: vi.fn(function ({ element }) {
    this.element = element;
    this.setLngLat = vi.fn().mockReturnThis();
    this.addTo = vi.fn().mockReturnThis();
    this.getElement = () => element;
  }),
}));

describe('busMapLayers marker creators', () => {
  beforeEach(() => {
    globalThis.document = {
      createElement: () => ({
        style: {},
        className: '',
        title: '',
        innerHTML: '',
        addEventListener: vi.fn(),
        appendChild: vi.fn(),
        setAttribute: vi.fn(),
        getAttribute: vi.fn(),
      }),
    };
  });

  afterEach(() => {
    delete globalThis.document;
  });

  it('creates feeder bus stop marker as a rectangular wrap with EMT text without jelly transitions', () => {
    const mockMap = { isStyleLoaded: () => true };
    const stop = {
      stopCode: '1002',
      stopName: 'Carrer de Colón',
      coordinates: [-0.375, 39.469],
      walkMin: 2,
    };

    const marker = createFeederStopMarker(mockMap, stop, () => {});
    const el = marker.getElement();

    expect(el.className).toBe('emt-stop-marker');
    expect(el.style.cssText).not.toContain('transition: transform'); // Prevents jelly movement on root marker
    expect(el.title).toContain('1002');
  });

  it('hugs the EMT letters: horizontal padding 3px (was 4.5px, #108)', () => {
    const marker = createFeederStopMarker({ isStyleLoaded: () => true }, { stopCode: '1', coordinates: [-0.375, 39.469] }, () => {});
    const badge = marker.getElement().appendChild.mock.calls[0][0];
    expect(badge.style.cssText).toContain('padding: 1.5px 3px');
  });

  it('creates bus stop node marker as a rectangular wrap with EMT text', () => {
    const mockMap = { isStyleLoaded: () => true };
    const stop = {
      code: '1004',
      name: 'Xàtiva',
      coordinates: [-0.377, 39.467],
    };

    const marker = createBusStopNodeMarker(mockMap, stop, () => {});
    const el = marker.getElement();

    expect(el.className).toBe('emt-stop-marker');
    expect(el.style.cssText).not.toContain('transition: transform');
  });

  it('creates feeder bus stop marker with is-selected and elevated zIndex when isSelected is true', () => {
    const mockMap = { isStyleLoaded: () => true };
    const stop = {
      stopCode: '1002',
      stopName: 'Carrer de Colón',
      coordinates: [-0.375, 39.469],
    };

    const marker = createFeederStopMarker(mockMap, stop, () => {}, true);
    const el = marker.getElement();

    expect(el.className).toBe('emt-stop-marker');
    expect(el.style.cssText).toContain('z-index: 50');
  });

  it('sets a line from the live feed as text, never as HTML (#436)', () => {
    const bus = { line: '<img src=x onerror=alert(1)>', destination: '<img src=x onerror=alert(1)>', speedKmh: 10, nextStop: 'Y', coordinates: [-0.375, 39.469] };
    const el = createLiveBusMarker({ isStyleLoaded: () => true }, bus, () => {}).getElement();
    expect(el.appendChild.mock.calls[0][0].innerHTML).not.toContain('<img');
  });

  it('wraps the live bus pill so Text Size scaling never touches the map-positioned marker element', () => {
    const mockMap = { isStyleLoaded: () => true };
    const bus = { line: '7', destination: 'X', speedKmh: 10, nextStop: 'Y', coordinates: [-0.375, 39.469] };

    const marker = createLiveBusMarker(mockMap, bus, () => {});
    const el = marker.getElement();

    expect(el.className).toBe('live-bus-marker');
    expect(el.appendChild).toHaveBeenCalledTimes(1);
    const pill = el.appendChild.mock.calls[0][0];
    expect(pill.className).toBe('live-bus-pill');
    expect(pill.style.cssText).toContain('font: 800 11px/1 var(--font-ui)');
  });
});

describe('EMT stop marker line chips (#116)', () => {
  beforeEach(() => {
    globalThis.document = {
      createElement: () => ({ style: {}, className: '', title: '', innerHTML: '', addEventListener: vi.fn(), appendChild: vi.fn(), setAttribute: vi.fn(), getAttribute: vi.fn() }),
    };
  });
  afterEach(() => { delete globalThis.document; });

  const badgeFor = (stop) => createFeederStopMarker({ isStyleLoaded: () => true }, stop, () => {}).getElement().appendChild.mock.calls[0][0];

  it('keeps the EMT logo and adds the stop line chips, sorted, in the same badge', () => {
    const badge = badgeFor({ stopCode: '1', coordinates: [-0.375, 39.469], lines: ['81', '31'] });
    expect(badge.innerHTML).toContain('emt-stop-logo');
    expect(badge.innerHTML.indexOf('>31<')).toBeLessThan(badge.innerHTML.indexOf('>81<'));
    expect(badge.className).toContain('has-lines');
  });

  it('a stop without line data keeps the logo only', () => {
    const badge = badgeFor({ stopCode: '2', coordinates: [-0.375, 39.469] });
    expect(badge.className).not.toContain('has-lines');
    expect(badge.innerHTML).not.toContain('emt-stop-lines');
  });
});

describe('MetroBus stop markers (#196)', () => {
  beforeEach(() => {
    globalThis.document = {
      createElement: () => ({ style: {}, className: '', title: '', innerHTML: '', addEventListener: vi.fn(), appendChild: vi.fn(), setAttribute: vi.fn(), getAttribute: vi.fn() }),
    };
  });
  afterEach(() => { delete globalThis.document; });
  const badgeFor = (stop) => createFeederStopMarker({ isStyleLoaded: () => true }, stop, () => {}).getElement().appendChild.mock.calls[0][0];

  it('draws a MetroBus-only stop as a yellow MetroBus badge with its own chips', () => {
    const badge = badgeFor({ stopCode: '9', network: 'metrobus', coordinates: [-0.375, 39.469], lines: ['150'] });
    expect(badge.className).toContain('metrobus-stop');
    expect(badge.innerHTML).toContain('metrobus-chip');
    expect(badge.innerHTML).not.toContain('>EMT<');
  });

  it('draws a Shared Stop once, as an EMT badge that also carries the MetroBus chips', () => {
    const badge = badgeFor({ stopCode: '2164', coordinates: [-0.375, 39.469], lines: ['31'], metrobusLines: ['150'] });
    expect(badge.className).not.toContain('metrobus-stop');
    expect(badge.innerHTML).toContain('>EMT<');
    expect(badge.innerHTML).toContain('metrobus-chip');
  });
});

describe('ensureBusLayers during a Journey (#190 M3)', () => {
  const fakeMap = (journeyOn) => {
    const sources = new Set();
    const layers = [];
    return {
      layers,
      isStyleLoaded: () => true,
      getContainer: () => ({ classList: { contains: (c) => journeyOn && c === 'journey-overlay-on' } }),
      getSource: (id) => (sources.has(id) ? {} : undefined),
      addSource: (id) => sources.add(id),
      addLayer: (l) => layers.push(l),
    };
  };

  it('adds the layers hidden while a Journey hides the network, so the walk circle cannot return after a theme swap', () => {
    const map = fakeMap(true);
    ensureBusLayers(map, 'dark');
    expect(map.layers.length).toBeGreaterThan(0);
    for (const l of map.layers) expect(l.layout?.visibility).toBe('none');
  });

  it('adds them visible otherwise', () => {
    const map = fakeMap(false);
    ensureBusLayers(map, 'dark');
    for (const l of map.layers) expect(l.layout?.visibility).not.toBe('none');
  });
});

// #547: Heading-up replaces one ease with the next, so no moveend arrives while the viewer keeps turning.
describe('syncOnTurn', () => {
  const setup = (headingUp = true) => {
    const on = {};
    const map = { bearing: 350, getBearing: () => map.bearing, getContainer: () => ({ dataset: headingUp ? { headingUp: 'true' } : {} }),
      on: (n, f) => { on[n] = f; }, off: (n) => { delete on[n]; } };
    const run = vi.fn();
    const turn = (b) => { map.bearing = b; on.move?.(); };
    return { run, turn, watch: syncOnTurn(map, run), on };
  };

  it('runs once the map has turned 10 degrees since the last sync, the short way round north', () => {
    const { run, turn, watch } = setup();
    turn(359);
    expect(run).not.toHaveBeenCalled();
    turn(1);
    expect(run).toHaveBeenCalledTimes(1);
    watch.mark(); // the sync ran
    turn(8);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('leaves a turn without Heading-up to moveend, and stops listening', () => {
    const { run, turn } = setup(false);
    turn(90);
    expect(run).not.toHaveBeenCalled();
    const { watch, on } = setup();
    watch.off();
    expect(on.move).toBeUndefined();
  });
});
