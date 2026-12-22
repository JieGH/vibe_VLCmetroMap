// @vitest-environment jsdom
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { renfeLineStyle } from '../../utils/renfeMapLayers';
import { Badges, PlaceMark, DepartureLine } from './journeyParts';

afterEach(cleanup);

describe('Renfe Ride Leg (#241)', () => {
  it('shows its line chip in the official Renfe line colour', () => {
    const { container } = render(<Badges leg={{ mode: 'renfe', lines: ['C1'] }} />);
    const chip = container.querySelector('.station-line-badge');
    expect(chip.textContent).toBe('C1');
    const probe = document.createElement('div');
    probe.style.background = renfeLineStyle('C1').background; // the browser normalises the colour the same way
    expect(chip.style.background).toBe(probe.style.background);
  });

  it('shows the train number in the departure row', () => {
    const leg = { mode: 'renfe', lines: ['C1'], headsign: 'Gandia' };
    const { container } = render(<DepartureLine leg={leg} d={{ line: 'C1', atMin: 600, number: '30716' }} nowMin={590} state="next" />);
    expect(container.textContent).toContain('30716');
  });

  it('shows the live platform in the departure row, nothing when there is none (#237)', () => {
    const leg = { mode: 'renfe', lines: ['C1'], headsign: 'Gandia' };
    const row = (d) => render(<DepartureLine leg={leg} d={{ line: 'C1', atMin: 600, ...d }} nowMin={590} state="next" />).container.textContent;
    expect(row({ platform: '3' })).toMatch(/3/);
    expect(row({ platform: '3' })).not.toBe(row({}));
  });

  it('marks a Renfe station endpoint with the red train icon, not the Metro m', () => {
    const { container } = render(<PlaceMark place={{ kind: 'station', network: 'renfe', id: '65000', name: 'Nord', coordinates: [0, 0] }} />);
    expect(container.textContent).toBe('');
    expect(container.querySelector('svg path')).not.toBeNull();
  });
});
