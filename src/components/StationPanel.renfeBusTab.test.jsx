// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import StationPanel from './StationPanel';

vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(() => Promise.resolve([])),
  fetchRenfeSalidas: vi.fn(() => Promise.resolve([])),
  RENFE_CACHE_TTL_MS: 20000,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Connecting Trains under the bus tab (#217)', () => {
  it('unmounts the Renfe section, so nothing polls, while the Bus tab is active', () => {
    vi.stubGlobal('location', { search: '?renfe=1' });
    const station = { properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.377375, 39.467186] } };
    const { container } = render(<StationPanel station={station} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    expect(container.querySelector('.renfe-connecting-trains')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /bus/i }));
    expect(container.querySelector('.renfe-connecting-trains')).toBeNull();
  });
});
