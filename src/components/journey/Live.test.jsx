// @vitest-environment jsdom
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { Live } from './journeyParts';
import en from '../../i18n/translations/en';

afterEach(cleanup);
const svgs = (on) => [...render(<Live on={on} />).container.querySelectorAll('svg')];

describe('Live', () => {
  it('real time: solid waves that pulse, hidden from screen readers', () => {
    const [svg, ...rest] = svgs(true);
    expect(rest).toEqual([]);
    expect(svg.dataset.testid).toBe('live');
    expect(svg.classList.contains('pulse')).toBe(true);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('path').hasAttribute('stroke-dasharray')).toBe(false);
  });
  it('not real time: dotted yellow waves that stay still, with a name for screen readers', () => {
    const [svg, ...rest] = svgs(false);
    expect(rest).toEqual([]);
    expect(svg.dataset.testid).toBe('not-live');
    expect(svg.classList.contains('pulse')).toBe(false);
    expect(svg.style.stroke).toBe('var(--entry-sign)');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(en.journey.notLive);
    expect(svg.querySelector('path').hasAttribute('stroke-dasharray')).toBe(true);
  });
  it.each([null, undefined])('%s: nothing', (on) => expect(svgs(on)).toEqual([]));
});
