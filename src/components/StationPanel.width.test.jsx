// @vitest-environment jsdom
// #383: only the two columns of "Todo" get the wide side panel; every other tab and a Journey are a board.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

vi.mock('../services/emtArrivalService', async (orig) => ({ ...(await orig()), fetchStopArrivals: vi.fn(async () => []), getEmtCachedArrivals: () => null }));
vi.mock('../services/metrobusArrivalService', async (orig) => ({ ...(await orig()), fetchMetrobusArrivals: vi.fn(async () => []) }));
vi.mock('./journey/JourneyUI', () => ({ default: () => <div data-testid="journey" /> }));

import StationPanel from './StationPanel';

const pin = { isPin: true, properties: { name: 'Map Ping', isPin: true, lines: [] }, geometry: { type: 'Point', coordinates: [-0.377375, 39.467186] } };
const userLocation = { status: 'located', coordinates: [-0.37, 39.47], fetchedAt: 1 };
const width = (c) => c.querySelector('.station-panel').style.width;

beforeEach(() => { window.innerWidth = 1440; });
afterEach(cleanup);

describe('side panel width of the "Where you\'re at" sheet', () => {
  it('is wide on "Todo" and a board on another tab and in a Journey', async () => {
    const { container } = render(<StationPanel station={pin} userLocation={userLocation} theme="dark" variant="A" isPin onClose={() => {}} />);
    await act(async () => {});
    expect(width(container)).toBe('min(680px, 55vw)');
    fireEvent.click(container.querySelector('.station-panel-expand'));
    expect(width(container)).toBe('min(820px, 68vw)');

    fireEvent.click(screen.getByRole('tab', { name: 'EMT bus departures' }));
    expect(width(container)).toBe('min(35rem, 68vw)');
    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(width(container)).toBe('min(820px, 68vw)');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /nav|get me here/i })); });
    expect(screen.getByTestId('journey')).toBeTruthy();
    expect(width(container)).toBe('min(35rem, 68vw)');
  });
});
