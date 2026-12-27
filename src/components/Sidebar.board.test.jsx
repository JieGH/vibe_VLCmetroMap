// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import Sidebar from './Sidebar';

describe('Sidebar departures board row (#413)', () => {
  const original = [window.innerWidth, window.innerHeight];
  afterEach(() => { cleanup(); [window.innerWidth, window.innerHeight] = original; });
  const rowAt = (width, height) => {
    [window.innerWidth, window.innerHeight] = [width, height];
    render(<Sidebar isOpen onToggleSidebar={() => {}} onOpenDashboard={() => {}} />);
    return screen.queryByText('Departures board');
  };

  it('is offered in a wide window', () => expect(rowAt(1280, 800)).not.toBeNull());
  it('is offered on an upright tablet', () => expect(rowAt(800, 1280)).not.toBeNull());
  it('is not offered on a phone turned sideways', () => expect(rowAt(844, 390)).toBeNull());
  it('is not offered on a phone', () => expect(rowAt(390, 844)).toBeNull());
});
