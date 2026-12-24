// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import SearchBar from './SearchBar';
import StationPanel from './StationPanel';
import { buildAddressPing } from '../utils/centrePin';
import { isCentrePinActive } from '../utils/centrePin';
import { hasMapSelection } from '../utils/selectionFocus';
import { SAMPLE_JOURNEY_PLAN } from '../services/journeyPlanner/sampleJourneyPlan';
import { searchAddresses } from '../services/geocoder';

vi.mock('../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));
vi.mock('../services/geocoder', () => ({
  searchAddresses: vi.fn(async () => [{ kind: 'pin', name: 'Carrer de Colón, 1, València', coordinates: [-0.3745, 39.4699] }]),
}));

// No landmarks here, so the address-fit tests see only addresses and the network groups (places: SearchBar.places.test.jsx).
vi.mock('../data/landmarks.json', () => ({ default: { categories: [], items: [] } }));

afterEach(cleanup);

const type = (value) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });

describe('SearchBar addresses', () => {
  it('lists address results after 3 characters and picking one drops a labelled Map Ping', async () => {
    const onSelectStation = vi.fn();
    render(<SearchBar onSelectStation={onSelectStation} onSelectLine={() => {}} selectedStation={null} />);
    type('zzzq colon');
    const row = await screen.findByText('Carrer de Colón, 1, València');
    expect(row.closest('[role=option]')).not.toBeNull();
    fireEvent.click(row);
    const [station, opts] = onSelectStation.mock.calls[0];
    expect(station.isPin).toBe(true);
    expect(station.properties.label).toBe('Carrer de Colón, 1, València');
    expect(station.geometry.coordinates).toEqual([-0.3745, 39.4699]);
    expect(opts.userLocation.coordinates).toEqual([-0.3745, 39.4699]);
    expect(opts.userLocation.isMapClick).toBe(true);
  });

  it('shows the loading wave while addresses are on their way, and drops it once they arrive', async () => {
    render(<SearchBar onSelectStation={() => {}} onSelectLine={() => {}} selectedStation={null} />);
    type('zzzq colon');
    expect(screen.getByRole('status', { name: 'Searching addresses…' })).toBeTruthy();
    await screen.findByText('Carrer de Colón, 1, València');
    expect(screen.queryByRole('status', { name: 'Searching addresses…' })).toBeNull();
  });

  it('shows nothing extra when the geocoder fails', async () => {
    searchAddresses.mockRejectedValueOnce(new Error('offline'));
    render(<SearchBar onSelectStation={() => {}} onSelectLine={() => {}} selectedStation={null} />);
    type('zzzq calle');
    await waitFor(() => expect(searchAddresses).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull()); // the failure ends the wave
    expect(screen.queryByRole('option')).toBeNull();
  });
});

describe('address ping', () => {
  const place = { name: 'Carrer de Colón, 1, València', coordinates: [-0.3745, 39.4699] };
  it('keeps the address label and still counts as a ping', () => {
    const { station } = buildAddressPing(place, 1);
    expect(station.properties.name).toBe('Map Ping');
    expect(station.properties.label).toBe(place.name);
    expect(hasMapSelection(station, null)).toBe(false);
    expect(isCentrePinActive({ centreMode: true, selectedStation: station })).toBe(true);
  });

  it('the sheet is named by the address and Navigate plans to it as the Destination', async () => {
    const { station, userLocation } = buildAddressPing(place, 1);
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={userLocation} />);
    expect(screen.getByLabelText(place.name)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Navigate' }));
    const to = await screen.findByTestId('to-field');
    expect(to.value).toBe(place.name);
  });
});

describe('SearchBar address rows', () => {
  const places = [1, 2, 3, 4].map(n => ({ kind: 'pin', name: `Carrer Reina ${n}, València`, coordinates: [-0.37, 39.47] }));
  const setHeight = (h) => Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
  const open = (q = 'reina') => {
    render(<SearchBar onSelectStation={() => {}} onSelectLine={() => {}} selectedStation={null} />);
    type(q);
  };
  const labels = () => screen.getAllByRole('option').map(o => o.textContent);
  afterEach(() => setHeight(768));

  it('with a small dropdown nothing is cut: the list scrolls inside the height that is left', async () => {
    searchAddresses.mockResolvedValueOnce(places);
    setHeight(150);
    open();
    await screen.findByText('Carrer Reina 1, València');
    expect(labels().filter(l => l.startsWith('Carrer Reina'))).toHaveLength(4);
    expect(screen.getByRole('listbox').style.maxHeight).toMatch(/^\d+px$/);
  });

  it('addresses come after the stations, and the other groups follow', async () => {
    searchAddresses.mockResolvedValueOnce(places);
    setHeight(2000);
    open('colon');
    await screen.findByText('Carrer Reina 1, València');
    const l = labels();
    expect(l[0]).toMatch(/Colón/);
    expect(l.findIndex(x => x.startsWith('Carrer Reina'))).toBeGreaterThan(0);
  });

  it('keyboard Enter picks the first shown row when nothing is highlighted', async () => {
    searchAddresses.mockResolvedValueOnce(places);
    setHeight(2000);
    const onSelectStation = vi.fn();
    render(<SearchBar onSelectStation={onSelectStation} onSelectLine={() => {}} selectedStation={null} />);
    type('zzzq reina');
    await screen.findByText('Carrer Reina 1, València');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(onSelectStation.mock.calls[0][0].properties.label).toBe('Carrer Reina 1, València');
  });

  it('keyboard arrows move the highlight to the next row', async () => {
    searchAddresses.mockResolvedValueOnce(places);
    setHeight(2000);
    const onSelectStation = vi.fn();
    render(<SearchBar onSelectStation={onSelectStation} onSelectLine={() => {}} selectedStation={null} />);
    type('zzzq reina');
    await screen.findByText('Carrer Reina 1, València');
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelectStation.mock.calls[0][0].properties.label).toBe('Carrer Reina 2, València');
  });

  it('while addresses load, and when the lookup returns nothing, the other results show', async () => {
    searchAddresses.mockResolvedValueOnce([]);
    setHeight(150);
    open('colon');
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
    await waitFor(() => expect(searchAddresses).toHaveBeenCalled());
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });
});
