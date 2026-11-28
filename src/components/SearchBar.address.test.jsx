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

afterEach(cleanup);

const type = (value) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });

describe('SearchBar addresses', () => {
  it('lists address results after 3 characters and picking one drops a labelled Map Ping', async () => {
    const onSelectStation = vi.fn();
    render(<SearchBar onSelectStation={onSelectStation} onSelectLine={() => {}} activeLineFilter={[]} selectedStation={null} />);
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

  it('shows nothing extra when the geocoder fails', async () => {
    searchAddresses.mockRejectedValueOnce(new Error('offline'));
    render(<SearchBar onSelectStation={() => {}} onSelectLine={() => {}} activeLineFilter={[]} selectedStation={null} />);
    type('zzzq calle');
    await waitFor(() => expect(searchAddresses).toHaveBeenCalled());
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
    fireEvent.click(screen.getByText('Navigate'));
    const to = await screen.findByTestId('to-field');
    expect(to.value).toBe(place.name);
  });
});
