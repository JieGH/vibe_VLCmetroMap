// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { asMapButton, asDecorative } from './mapMarkerA11y';

describe('map marker accessibility', () => {
  it('a marker button has a role and a name, no tab stop, and answers Enter and Space', () => {
    const el = document.createElement('div');
    el.innerHTML = '<div>m</div>';
    const select = vi.fn();
    asMapButton(el, 'Xàtiva', select);
    expect(el.getAttribute('role')).toBe('button');
    expect(el.getAttribute('aria-label')).toBe('Xàtiva');
    expect(el.getAttribute('tabindex')).toBe('-1');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('a decorative marker is hidden from a screen reader', () => {
    const el = document.createElement('div');
    asDecorative(el);
    expect(el.getAttribute('aria-hidden')).toBe('true');
  });
});
