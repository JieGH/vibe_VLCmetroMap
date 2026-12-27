// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ReportsAskCard from './ReportsAskCard';

afterEach(cleanup);

describe('ReportsAskCard', () => {
  const show = () => {
    const calls = { onAnswer: vi.fn(), onClose: vi.fn() };
    render(<ReportsAskCard {...calls} />);
    const [no, yes] = screen.getAllByRole('button');
    return { ...calls, no, yes };
  };

  it('gives each button its answer, and Escape none', () => {
    const { onAnswer, onClose, no, yes } = show();
    fireEvent.click(no);
    fireEvent.click(yes);
    expect(onAnswer.mock.calls).toEqual([[false], [true]]);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('nudges to neither answer: same look, and the focus is on the card', () => {
    const { no, yes } = show();
    expect(no.style.cssText).toBe(yes.style.cssText);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });

  it('links to the policy', () => {
    show();
    expect(screen.getByRole('link').getAttribute('href')).toMatch(/^https:\/\/xarxa\.net\/privacy/);
  });
});
