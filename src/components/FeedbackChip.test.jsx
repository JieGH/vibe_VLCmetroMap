// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import FeedbackChip from './FeedbackChip';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('FeedbackChip', () => {
  it('shows the short word and opens feedback when tapped', () => {
    const onOpen = vi.fn();
    render(<FeedbackChip onOpen={onOpen} />);
    const chip = screen.getByTestId('feedback-chip');
    expect(chip.textContent).toBe('Feedbacks');
    expect(chip.classList.contains('is-bare')).toBe(false);
    expect(chip.hasAttribute('aria-label')).toBe(false); // the word names it
    fireEvent.click(chip);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('is a sibling of the search button, so a tap never reaches it (no nested button)', () => {
    const search = vi.fn();
    const onOpen = vi.fn();
    const { container } = render(
      <div className="search-field"><button type="button" className="search-toggle-btn" onClick={search}>Search</button><FeedbackChip onOpen={onOpen} /></div>,
    );
    fireEvent.click(screen.getByTestId('feedback-chip'));
    expect(search).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalled();
    expect(container.querySelector('button button')).toBeNull();
  });

  it('keeps only the icon, named by the full label, when the word does not fit the width', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(70);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(50);
    render(<FeedbackChip onOpen={() => {}} />);
    const chip = screen.getByTestId('feedback-chip');
    expect(chip.classList.contains('is-bare')).toBe(true);
    expect(chip.getAttribute('aria-label')).toBe('Give feedback');
  });
});
