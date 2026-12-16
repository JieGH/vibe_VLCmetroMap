import { describe, it, expect, vi } from 'vitest';
import { createRenfeProxy, renfeUpstreamUrl } from '../functions/renfe-proxy.js';

const ok = () => new Response('{"entity":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
const req = (path, method = 'GET') => new Request(`https://site.test/api/renfe${path}`, { method });

describe('renfe-proxy allow-list', () => {
  it.each([
    ['/vehicle_positions.json', 'https://gtfsrt.renfe.com/vehicle_positions.json'],
    ['/trip_updates_LD.json', 'https://gtfsrt.renfe.com/trip_updates_LD.json'],
    ['/vehicle_positions_LD.json', 'https://gtfsrt.renfe.com/vehicle_positions_LD.json'],
    ['/alerts.json', 'https://gtfsrt.renfe.com/alerts.json'],
    ['/renfe-visor/flota.json', 'https://tiempo-real.renfe.com/renfe-visor/flota.json'],
    ['/renfe-json-cutter/write/salidas/estacion/65000.json', 'https://tiempo-real.renfe.com/renfe-json-cutter/write/salidas/estacion/65000.json'],
  ])('forwards %s', async (path, upstream) => {
    const fetchImpl = vi.fn(async () => ok());
    const res = await createRenfeProxy(fetchImpl)(req(path));
    expect(res.status).toBe(200);
    expect(fetchImpl.mock.calls[0][0]).toBe(upstream);
  });

  it.each([
    '/', '/other.json', '/vehicle_positions.json/../x', '/renfe-json-cutter/write/salidas/estacion/abc.json',
    '/renfe-json-cutter/write/salidas/estacion/65000.json/x', '/renfe-visor/other.json', '/renfe-json-cutter/write/salidas/estacion/6500012345.json', '//evil.test/vehicle_positions.json',
  ])('answers 404 for %s without calling upstream', async (path) => {
    const fetchImpl = vi.fn(async () => ok());
    const res = await createRenfeProxy(fetchImpl)(req(path));
    expect(res.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses anything but a read', async () => {
    const fetchImpl = vi.fn(async () => ok());
    expect((await createRenfeProxy(fetchImpl)(req('/alerts.json', 'POST'))).status).toBe(405);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('exposes the same check for the dev proxy', () => {
    expect(renfeUpstreamUrl('/api/renfe/alerts.json')).toBe('https://gtfsrt.renfe.com/alerts.json');
    expect(renfeUpstreamUrl('/api/renfe/nope')).toBeNull();
  });
});

describe('renfe-proxy upstream call', () => {
  it('sends a browser User-Agent and lets a good answer be cached for 30 s', async () => {
    const fetchImpl = vi.fn(async () => ok());
    const res = await createRenfeProxy(fetchImpl)(req('/vehicle_positions.json'));
    expect(fetchImpl.mock.calls[0][1].headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
    expect(res.headers.get('cache-control')).toContain('max-age=30');
  });

  it('does not cache an upstream error, and passes its status', async () => {
    const res = await createRenfeProxy(async () => new Response('x', { status: 503 }))(req('/vehicle_positions.json'));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBeNull();
  });

  it('answers 502 when Renfe is unreachable', async () => {
    const res = await createRenfeProxy(async () => { throw new TypeError('fetch failed'); })(req('/vehicle_positions.json'));
    expect(res.status).toBe(502);
  });
});
