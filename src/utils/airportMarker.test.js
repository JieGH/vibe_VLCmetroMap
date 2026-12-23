// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createAirportMarkerElement } from './airportMarker';

describe('airport marker', () => {
  it('is a labelled button whose click opens the board and does not reach the map', () => {
    const onClick = vi.fn();
    const outer = vi.fn();
    const wrap = document.createElement('div');
    wrap.addEventListener('click', outer);
    const el = createAirportMarkerElement('Airport flights', onClick);
    wrap.appendChild(el);
    el.click();
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('aria-label')).toBe('Airport flights');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});
