import { describe, it, expect, vi } from 'vitest';

// Synthetic MetroBus data: line id "7" collides with another line's short name, and one line is circular.
vi.mock('./emtData', () => ({ getAllBusStops: () => [{ stopCode: '10', stopName: 'EMT Name', coordinates: [0, 0] }] }));
vi.mock('./metrobusData', () => ({
  METROBUS_COLOR: '#fc0',
  getMetrobusLines: async () => [
    { id: '1', shortName: '7', longName: 'By short name' },
    { id: '7', shortName: '9', longName: 'By id' },
    { id: '3', shortName: '3C', longName: 'Circular' },
  ],
  getMetrobusLineDetail: async (id) => ({
    stops: id === '3' ? { 0: ['10', '11', '10'], 1: ['11', '10'] } : { 0: ['10'] },
    shapes: {},
  }),
  getMetrobusStops: async () => [
    { stopCode: '10', stopName: 'MB Name', coordinates: [0, 0], lines: ['3C'] },
    { stopCode: '11', stopName: 'Only', coordinates: [1, 1], lines: ['3C'] },
  ],
  getSharedStops: async () => new Set(['10']),
}));

import { getMetrobusLineView } from './metrobusLineView';

describe('getMetrobusLineView edge cases (#198)', () => {
  it('prefers the line id over another line short name', async () => {
    expect((await getMetrobusLineView('7')).name).toBe('By id');
  });

  it('lists repeated stop codes of a circular line once', async () => {
    const view = await getMetrobusLineView('3C');
    expect(view.stops.map((s) => s.code)).toEqual(['10', '11']);
  });

  it('keeps the EMT name for a Shared Stop and the MetroBus name otherwise', async () => {
    const view = await getMetrobusLineView('3C');
    expect(view.stops.map((s) => s.name ?? s.stopName)).toEqual(['EMT Name', 'MB Name'].slice(0, 1).concat('Only'));
  });
});
