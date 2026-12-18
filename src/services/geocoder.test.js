import { describe, it, expect, vi, afterEach } from 'vitest';
import { searchAddresses, nearNetwork } from './geocoder';
import { setRenfeRoute, resetRenfeRouteSwitch } from '../utils/renfeRouteSwitch';

const item = (address, lat, lng) => ({ address, type: 'portal', lat, lng });
const mockFetch = (items) => vi.fn(async () => ({ ok: true, json: async () => items }));
afterEach(() => { vi.unstubAllGlobals(); resetRenfeRouteSwitch(); });

describe('MetroBus and the 1 km rule (#207)', () => {
  it('accepts an address near only a MetroBus stop', async () => {
    const { default: stops } = await import('../data/metrobus/stops.json');
    const lone = stops.find((s) => !nearNetwork(s.coordinates)); // a MetroBus stop with no Metro or EMT stop within 1 km
    expect(lone).toBeDefined();
    const [lng, lat] = lone.coordinates;
    vi.stubGlobal('fetch', mockFetch([item('CALLE X 1, València', lat, lng)]));
    expect(await searchAddresses('calle x')).toHaveLength(1);
  });
});

describe('searchAddresses', () => {
  it('keeps València addresses near the network as pins and drops far or coordinate-less ones', async () => {
    vi.stubGlobal('fetch', mockFetch([
      item('CALLE COLON 10, València', 39.4675, -0.3694),
      item('CALLE COLON, Valencia del Ventoso', 38.2563, -6.4608),
      { address: 'CALLE COLÓN, València', type: 'callejero', lat: 0, lng: 0 },
    ]));
    expect(await searchAddresses('calle colon 10')).toEqual([{ kind: 'pin', name: 'CALLE COLON 10, València', coordinates: [-0.3694, 39.4675] }]);
  });

  it('caches by query', async () => {
    const f = mockFetch([]);
    vi.stubGlobal('fetch', f);
    await searchAddresses('cache me');
    await searchAddresses(' Cache Me ');
    expect(f).toHaveBeenCalledTimes(2); // València, then the province; the repeat is cached
    expect(f.mock.calls.map((c) => c[0])).toEqual([expect.stringContaining('municipio_filter='), expect.stringContaining('provincia_filter=')]);
  });

  it('passes the abort signal and rejects when aborted', async () => {
    vi.stubGlobal('fetch', vi.fn((_u, { signal }) => new Promise((_r, rej) => signal.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))))));
    const ac = new AbortController();
    const p = searchAddresses('abort me', { signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toThrow();
  });
});

describe('Renfe and the 1 km rule (#239)', () => {
  it('counts a Renfe station only with the switch on', async () => {
    const { default: stations } = await import('../data/renfe/stations.json');
    setRenfeRoute(false); // Metro and EMT only, or every station would be near itself
    const lone = stations.find((s) => s.lines.length && !nearNetwork([s.lon, s.lat])); // a Renfe station with no Metro or EMT stop within 1 km
    expect(lone).toBeDefined();
    const near = [lone.lon + 0.002, lone.lat];
    setRenfeRoute(false);
    expect(nearNetwork(near)).toBe(false);
    setRenfeRoute(true);
    expect(nearNetwork(near)).toBe(true);
    vi.stubGlobal('fetch', mockFetch([item('CALLE X 1, Gandia', near[1], near[0])]));
    expect(await searchAddresses('calle x gandia')).toHaveLength(1);
  });
});
