// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import StationPanel from './StationPanel';

vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(() => Promise.resolve([])),
  fetchRenfeSalidas: vi.fn(() => Promise.resolve([])),
  cancelledTrainNumbers: () => new Set(),
  RENFE_CACHE_TTL_MS: 20000,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Connecting Trains under the bus tab (#217)', () => {
  it('unmounts the Renfe section, so nothing polls, while the Bus tab is active', async () => {
    const station = { properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.377375, 39.467186] } };
    const { container } = render(<StationPanel station={station} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    await screen.findByText('Connecting Trains');
    expect(container.querySelector('.renfe-connecting-trains')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /bus/i }));
    expect(container.querySelector('.renfe-connecting-trains')).toBeNull();
  });

  it('sits below the Metro section at a matched station, and is absent out of range', async () => {
    const at = (coordinates) => render(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates } }} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    const near = at([-0.377375, 39.467186]);
    await screen.findByText('Connecting Trains');
    expect(near.container.textContent).toContain('València-Estació del Nord');
    const html = near.container.innerHTML;
    expect(html.indexOf('compact-metro-section')).toBeLessThan(html.indexOf('renfe-connecting-trains'));
    cleanup();
    const far = at([-0.3382369876, 39.4649391174]); // Marítim: no Renfe station within 450 m
    await new Promise((r) => setTimeout(r, 50)); // lets the lazy chunk settle
    expect(far.container.querySelector('.renfe-connecting-trains')).toBeNull();
  });

  it('has a Train tab after EMT (#230): full-width Connecting Trains only, none on Metro, hidden out of range', async () => {
    const at = (coordinates) => render(<StationPanel station={{ properties: { name: 'Xàtiva', lines: ['3'], apiId: 10 }, geometry: { type: 'Point', coordinates } }} theme="dark" variant="A" isPin={true} onClose={() => {}} />);
    const { container } = at([-0.377375, 39.467186]);
    await screen.findByText('Connecting Trains');
    const tabs = screen.getAllByRole('tab').map((b) => b.getAttribute('aria-label'));
    expect(tabs[tabs.length - 1]).toMatch(/renfe/i);
    fireEvent.click(screen.getByRole('tab', { name: /metro/i }));
    expect(container.querySelector('.renfe-connecting-trains')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /renfe/i }));
    await screen.findByText('Connecting Trains');
    expect(container.querySelector('.compact-metro-section')?.parentElement.style.display).toBe('none');
    cleanup();
    const far = at([-0.3382369876, 39.4649391174]);
    expect(far.container.querySelector('[role="tab"][aria-label*="renfe" i]')).toBeNull();
  });
});
