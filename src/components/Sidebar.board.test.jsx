// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import Sidebar from './Sidebar';

describe('Sidebar departures board row (#413)', () => {
  const original = window.innerWidth;
  afterEach(() => { cleanup(); window.innerWidth = original; });
  const rowAt = (width) => {
    window.innerWidth = width;
    render(<Sidebar isOpen onToggleSidebar={() => {}} onOpenDashboard={() => {}} />);
    return screen.queryByText('Departures board');
  };

  it('is offered in a wide window', () => expect(rowAt(1280)).not.toBeNull());
  it('is not offered on a phone', () => expect(rowAt(390)).toBeNull());
});
