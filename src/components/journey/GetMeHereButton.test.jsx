// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import GetMeHereButton from './GetMeHereButton';

afterEach(cleanup);

describe('GetMeHereButton looks', () => {
  it.each([
    ['navigate', '', 'rgb(22, 24, 29)'], // a route icon alone, named for a screen reader
    ['go', 'Go', 'rgb(255, 255, 255)'],
    ['onTrip', 'On trip', 'rgb(255, 255, 255)'],
  ])('%s reads %s', (mode, label, color) => {
    const onClick = vi.fn();
    render(<GetMeHereButton mode={mode} onClick={onClick} />);
    const b = screen.getByTestId('get-me-here');
    expect(b.textContent.trim()).toBe(label);
    expect(b.getAttribute('aria-label')).toBe(mode === 'navigate' ? 'Navigate' : null);
    expect(b.getAttribute('title')).toBe(mode === 'navigate' ? 'Navigate' : null);
    expect(b.querySelector(mode === 'navigate' ? 'svg.lucide-route' : 'svg.lucide-arrow-up')).toBeTruthy();
    expect(b.style.color).toBe(color);
    expect(b.style.background).toBe(mode === 'navigate' ? 'rgb(250, 204, 21)' : 'rgb(46, 125, 50)');
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
