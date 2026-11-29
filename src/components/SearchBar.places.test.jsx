// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import SearchBar from './SearchBar';

vi.mock('../services/geocoder', () => ({
  searchAddresses: vi.fn(async () => [{ kind: 'pin', name: 'Carrer del Mercat, 1, València', coordinates: [-0.3745, 39.4699] }]),
}));
vi.mock('../data/landmarks.json', () => ({
  default: {
    categories: ['market', 'townhall'],
    items: [
      ['Mercat Central', -0.37893, 39.4735, 0, 1, ['Mercado Central']],
      ['Ajuntament de València', -0.3772, 39.4698, 1, 1, ['Ayuntamiento de Valencia']],
      ['Xàtiva Bar', -0.37, 39.46, 0, 0],
    ],
  },
}));

afterEach(cleanup);

const open = (onSelectStation = () => {}) => {
  render(<SearchBar onSelectStation={onSelectStation} onSelectLine={() => {}} activeLineFilter={[]} selectedStation={null} />);
  return (value) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });
};
const rows = () => screen.getAllByRole('option').map((o) => o.textContent);

describe('SearchBar places', () => {
  it('finds a landmark by its Spanish name, with its category, and picking it drops a labelled pin', async () => {
    const onSelectStation = vi.fn();
    open(onSelectStation)('mercado central');
    const row = (await screen.findByText('Mercat Central')).closest('[role=option]');
    expect(row.textContent).toContain('Market');
    fireEvent.click(row);
    const [station, opts] = onSelectStation.mock.calls[0];
    expect(station.properties.label).toBe('Mercat Central');
    expect(station.geometry.coordinates).toEqual([-0.37893, 39.4735]);
    expect(opts.userLocation.isMapClick).toBe(true);
  });

  it('lists places before addresses, and keyboard order follows the render order', async () => {
    const onSelectStation = vi.fn();
    const type = open(onSelectStation);
    type('mercat');
    await screen.findByText('Carrer del Mercat, 1, València');
    expect(rows()[0]).toContain('Mercat Central');
    expect(rows()[1]).toContain('Carrer del Mercat');
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelectStation.mock.calls[0][0].properties.label).toBe('Carrer del Mercat, 1, València');
  });

  it('keeps a station that starts with the query above the places', async () => {
    open()('xàtiva');
    await screen.findByText('Xàtiva Bar');
    const r = rows();
    expect(r.findIndex((x) => x.startsWith('Xàtiva') && x.includes('Lines'))).toBeLessThan(r.findIndex((x) => x.startsWith('Xàtiva Bar')));
  });

  it('drops an address that has the name of a shown place', async () => {
    const geocoder = await import('../services/geocoder');
    geocoder.searchAddresses.mockResolvedValueOnce([{ kind: 'pin', name: 'Mercat Central', coordinates: [-0.37, 39.47] }]);
    open()('mercat central');
    await screen.findByText('Mercat Central');
    expect(screen.getAllByText('Mercat Central')).toHaveLength(1);
  });
});
