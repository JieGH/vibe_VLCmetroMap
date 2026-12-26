// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import ZoomButtons from './ZoomButtons';

const h = vi.hoisted(() => ({ reduced: false }));
vi.mock('../utils/reducedMotion', () => ({ reducedMotion: () => h.reduced }));

// Moves like MapLibre: an ease with the same easeId goes on without a moveend, any other move ends it first.
const fakeMap = (zoom = 14) => {
  const on = {};
  const m = {
    zoom, min: 9, moving: null, eases: [],
    on: (n, f) => { (on[n] ??= new Set()).add(f); }, off: (n, f) => on[n]?.delete(f),
    once: (n, f) => { const g = (e) => { m.off(n, g); f(e); }; m.on(n, g); },
    fire: (n) => act(() => { [...(on[n] ?? [])].forEach((f) => f({})); }),
    getZoom: () => m.zoom, getMinZoom: () => m.min, getMaxZoom: () => 22, isMoving: () => m.moving !== null,
    start: (id) => { if (m.moving !== null && m.moving !== id) m.end(); m.moving = id; },
    end: (z = m.zoom) => { m.zoom = z; m.moving = null; m.fire('zoomend'); m.fire('moveend'); },
    easeTo: (o, data) => { m.start(o.easeId); m.eases.push({ ...o, data }); if (o.duration === 0) m.end(o.zoom); },
  };
  return m;
};
const zooms = (m) => m.eases.map((e) => e.zoom);
const plus = () => screen.getByRole('button', { name: 'Zoom in' });
const minus = () => screen.getByRole('button', { name: 'Zoom out' });

beforeEach(() => { h.reduced = false; });
afterEach(cleanup);

describe('ZoomButtons', () => {
  it('waits for the map, then zooms one level as a hand would', () => {
    const { rerender } = render(<ZoomButtons map={null} />);
    expect(plus().disabled && minus().disabled).toBe(true);
    const m = fakeMap();
    rerender(<ZoomButtons map={m} />);
    fireEvent.click(plus());
    expect(zooms(m)).toEqual([15]);
    expect(m.eases[0].data.originalEvent).toBeTruthy(); // else a late GPS fix undoes the zoom (#334)
  });

  it('adds fast clicks up, both ways', () => {
    const m = fakeMap();
    render(<ZoomButtons map={m} />);
    fireEvent.click(plus()); m.zoom = 14.2;
    fireEvent.click(plus()); fireEvent.click(plus()); fireEvent.click(minus());
    expect(zooms(m)).toEqual([15, 16, 17, 16]);
  });

  it('lets a wheel zoom or a flight to a Station end first, and starts from there', () => {
    const m = fakeMap();
    render(<ZoomButtons map={m} />);
    fireEvent.click(plus()); m.end(15);
    m.start('wheel');
    fireEvent.click(plus()); fireEvent.click(plus());
    expect(zooms(m)).toEqual([15]);
    m.end(12);
    expect(zooms(m)).toEqual([15, 13, 14]);
  });

  it('is disabled at the limits, also when a resize moves the smallest zoom', () => {
    const m = fakeMap(21.5);
    render(<ZoomButtons map={m} />);
    fireEvent.click(plus());
    expect(zooms(m)).toEqual([22]);
    m.end(22);
    expect(plus().disabled).toBe(true);
    m.end(10);
    expect(plus().disabled || minus().disabled).toBe(false);
    m.min = 10; m.fire('resize');
    expect(minus().disabled).toBe(true);
  });

  it('jumps without an animation for people who ask for reduced motion', () => {
    h.reduced = true;
    const m = fakeMap();
    render(<ZoomButtons map={m} />);
    fireEvent.click(plus()); fireEvent.click(plus());
    expect(m.eases.map((e) => [e.zoom, e.duration])).toEqual([[15, 0], [16, 0]]);
  });
});
