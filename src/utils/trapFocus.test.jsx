// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { trapFocus } from './trapFocus';

const Host = () => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>opener</button>
      {open && (
        <div role="dialog" aria-label="d" tabIndex={-1} ref={trapFocus}>
          <button>first</button>
          <button onClick={() => setOpen(false)}>last</button>
        </div>
      )}
    </div>
  );
};

describe('trapFocus', () => {
  it('moves focus into the dialog, keeps Tab inside, and gives focus back on close', () => {
    render(<Host />);
    const opener = screen.getByText('opener');
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    const last = screen.getByText('last');
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByText('first'));
    fireEvent.keyDown(screen.getByText('first'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.click(last);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves a field that already has focus inside the dialog alone', () => {
    const Field = () => <div role="dialog" tabIndex={-1} ref={trapFocus}><input aria-label="f" autoFocus /></div>;
    render(<Field />);
    expect(document.activeElement).toBe(screen.getByLabelText('f'));
  });
});
