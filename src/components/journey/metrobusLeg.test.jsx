// @vitest-environment jsdom
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { Badges, PlaceMark, DepartureLine } from './journeyParts';

afterEach(cleanup);

const badgeBg = (root) => root.querySelector('.bus-badge').style.background;

describe('MetroBus Ride Leg (#208)', () => {
  it('shows its line badges in MetroBus yellow, EMT ones stay red', () => {
    const { container, rerender } = render(<Badges leg={{ mode: 'metrobus', lines: ['150'] }} />);
    expect(badgeBg(container)).toBe('rgb(255, 170, 0)');
    rerender(<Badges leg={{ mode: 'bus', lines: ['32'] }} />);
    expect(badgeBg(container)).toBe('rgb(214, 40, 40)');
  });

  it('shows the departure row badge in yellow', () => {
    const leg = { mode: 'metrobus', lines: ['150'], headsign: 'Torrent' };
    const { container } = render(<DepartureLine leg={leg} d={{ line: '150', atMin: 600 }} nowMin={590} state="next" />);
    expect(badgeBg(container)).toBe('rgb(255, 170, 0)');
  });

  it('marks a MetroBus stop endpoint with the MetrobusMark, an EMT one with the EmtMark', () => {
    const stop = { kind: 'busStop', id: '3460', name: 'Blasco', coordinates: [0, 0] };
    const { container, rerender } = render(<PlaceMark place={{ ...stop, network: 'metrobus' }} />);
    const metrobus = container.innerHTML;
    rerender(<PlaceMark place={stop} />);
    expect(container.innerHTML).not.toBe(metrobus);
    expect(metrobus).toMatch(/255, ?170, ?0|#FFAA00/i);
    expect(container.innerHTML).toMatch(/214, 40, 40/);
  });
});
