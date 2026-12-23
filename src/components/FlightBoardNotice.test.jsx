// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import FlightBoardNotice from './FlightBoardNotice';

afterEach(cleanup);

it('closes with Escape and with its button, and the focused button gets the amber ring', () => {
  const onClose = vi.fn();
  render(<FlightBoardNotice textKey="flights.loading" onClose={onClose} />);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  const button = screen.getByRole('button');
  fireEvent.focus(button);
  expect(button.style.outline).toBe('3px solid rgb(255, 178, 36)');
  fireEvent.click(button);
  expect(onClose).toHaveBeenCalledTimes(2);
});
