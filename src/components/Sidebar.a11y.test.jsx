// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(cleanup);
import Sidebar from './Sidebar';

vi.mock('../utils/platform', () => ({ isAndroid: () => true, updatesFromGitHub: () => false }));

const Host = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(!open)}>open-menu</button>
      <Sidebar isOpen={open} onToggleSidebar={() => setOpen(false)} trainStats={{ live: 0, confirmed: 0 }} onOpenAbout={() => {}} />
    </>
  );
};

describe('Sidebar for keyboard and screen reader', () => {
  it('is inert and not a dialog while closed', () => {
    const { container } = render(<Host />);
    const side = container.querySelector('.sidebar');
    expect(side.hasAttribute('inert')).toBe(true);
    expect(side.getAttribute('role')).toBeNull();
  });

  it('takes the focus when it opens and gives it back to the menu button when it closes', () => {
    const { container } = render(<Host />);
    const button = screen.getByText('open-menu');
    button.focus();
    fireEvent.click(button);
    const side = container.querySelector('.sidebar');
    expect(side.hasAttribute('inert')).toBe(false);
    expect(side.contains(document.activeElement)).toBe(true);
    // Used up (false): in an Android browser the same Escape would also fire the CloseWatcher of the layer under the menu (#487).
    expect(fireEvent.keyDown(window, { key: 'Escape' })).toBe(false);
    expect(side.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(button);
  });
});
