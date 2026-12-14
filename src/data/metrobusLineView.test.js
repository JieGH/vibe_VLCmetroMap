import { describe, it, expect } from 'vitest';
import { getMetrobusLineView } from './metrobusLineView';
import { getMetrobusLines, METROBUS_COLOR } from './metrobusData';

describe('getMetrobusLineView (#198)', () => {
  it('finds a line by short name or id and returns the card and route data', async () => {
    const view = await getMetrobusLineView('106A');
    expect(view).toMatchObject({ id: '106A', network: 'metrobus', color: METROBUS_COLOR, name: 'Torrent - C.C. Bonaire - Aeroport' });
    expect((await getMetrobusLineView('106'))?.id).toBe('106A'); // a board passes the id
    expect(view.routes.length).toBe(2);
    expect(view.routes.every((r) => r.color === METROBUS_COLOR && r.coordinates.length > 1)).toBe(true);
  });

  it('lists each stop once as a tappable MetroBus stop', async () => {
    const view = await getMetrobusLineView('106A');
    const codes = view.stops.map((s) => s.stopCode);
    expect(new Set(codes).size).toBe(codes.length);
    const mbOnly = view.stops.find((s) => s.network === 'metrobus');
    expect(mbOnly).toMatchObject({ stopCode: expect.any(String), stopName: expect.any(String), coordinates: expect.any(Array), lines: expect.any(Array) });
    expect(mbOnly.code).toBe(mbOnly.stopCode);
  });

  it('opens a Shared Stop as the EMT stop carrying metrobusLines', async () => {
    const view = await getMetrobusLineView('106A');
    const shared = view.stops.find((s) => s.metrobusLines);
    if (shared) expect(shared.network).toBeUndefined();
    expect(view.stops.some((s) => s.network === 'metrobus' || s.metrobusLines)).toBe(true);
  });

  it('draws a single-direction line with one route', async () => {
    const lines = await getMetrobusLines();
    const one = lines.find((l) => l.directions.length === 1);
    const view = await getMetrobusLineView(one.shortName);
    expect(view.routes).toHaveLength(1);
  });

  it('returns null for an unknown line', async () => {
    expect(await getMetrobusLineView('nope')).toBeNull();
  });
});
