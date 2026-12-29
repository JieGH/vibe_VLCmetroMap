// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(cleanup);
import Sidebar from './Sidebar';

const h = vi.hoisted(() => ({ webBack: false }));
vi.mock('../utils/platform', () => ({ isAndroid: () => true, isAndroidWebWithBack: () => h.webBack, updatesFromGitHub: () => false }));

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
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(side.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  // The same Escape would also fire the CloseWatcher of the layer under the menu (#487).
  it.each([[true, 'uses up the Escape that closes it in an Android browser'], [false, 'leaves Escape as it was elsewhere']])('%s: %s', (webBack) => {
    h.webBack = webBack;
    render(<Host />);
    fireEvent.click(screen.getByText('open-menu'));
    expect(fireEvent.keyDown(window, { key: 'Escape' })).toBe(!webBack);
  });
});
