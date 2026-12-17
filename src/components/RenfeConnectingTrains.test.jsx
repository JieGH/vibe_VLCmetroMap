// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import RenfeConnectingTrains from './RenfeConnectingTrains';

vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(() => Promise.resolve([])),
  fetchRenfeSalidas: vi.fn(() => Promise.resolve([])),
  RENFE_CACHE_TTL_MS: 20000,
}));

afterEach(cleanup);

describe('Connecting Trains cards (#231)', () => {
  it('open the Renfe Station board, with the station the map passes', () => {
    const onSelectRenfeStation = vi.fn();
    render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} onSelectRenfeStation={onSelectRenfeStation} />);
    fireEvent.click(screen.getAllByTestId('renfe-card')[0]);
    const arg = onSelectRenfeStation.mock.calls[0][0];
    expect(arg).toMatchObject({ name: expect.any(String), lines: expect.any(Array), coordinates: [expect.any(Number), expect.any(Number)] });
    expect(arg.id).toBeTruthy();
  });
});
