// @vitest-environment jsdom
import React, { Profiler } from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import NorthButton from './NorthButton';

const h = vi.hoisted(() => ({ reduced: false }));
vi.mock('../utils/reducedMotion', () => ({ reducedMotion: () => h.reduced }));

const fakeMap = (bearing = 0) => {
  const on = {};
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.tabIndex = 0;
  const m = {
    bearing, eases: [], moving: false,
    on: (n, f) => { (on[n] ??= new Set()).add(f); }, off: (n, f) => on[n]?.forEach((g) => { if (g === f || g.f === f) on[n].delete(g); }),
    once: (n, f) => { const g = (e) => { m.off(n, g); f(e); }; g.f = f; m.on(n, g); },
    isMoving: () => m.moving, getCanvas: () => canvas,
    listeners: (n) => on[n]?.size ?? 0,
    fire: (n) => act(() => { [...(on[n] ?? [])].forEach((f) => f({})); }),
    end: () => { m.moving = false; m.fire('moveend'); },
    getBearing: () => m.bearing,
    turn: (b) => act(() => { m.bearing = b; [...(on.rotate ?? [])].forEach((f) => f({})); }),
    easeTo: (o, data) => { m.eases.push([o, data]); },
  };
  return m;
};
const button = () => screen.queryByRole('button', { name: 'Turn the map north up' });
const needle = () => button().querySelector('svg').style.transform;

beforeEach(() => { h.reduced = false; });
afterEach(cleanup);

describe('NorthButton', () => {
  it('shows only while the map is turned', () => {
    const { rerender } = render(<NorthButton map={null} />);
    expect(button()).toBeNull();
    const m = fakeMap();
    rerender(<NorthButton map={m} />);
    expect(button()).toBeNull();
    m.turn(40);
    expect(button()).toBeTruthy();
    m.turn(0);
    expect(button()).toBeNull();
  });
});

describe('the needle', () => {
  it('tells its north half apart with the blue of the locate icon', () => {
    render(<NorthButton map={fakeMap(40)} />);
    const [north, south] = button().querySelectorAll('path');
    expect([north.getAttribute('fill'), south.getAttribute('fill')]).toEqual(['var(--accent-ui)', 'var(--float-outline)']);
  });

  it('points north, from the first moment the button shows', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    expect(needle()).toBe('rotate(-40deg)');
    m.turn(-90);
    expect(needle()).toBe('rotate(90deg)');
  });

  it('follows the map without a render', () => {
    const m = fakeMap();
    const onRender = vi.fn();
    render(<Profiler id="n" onRender={onRender}><NorthButton map={m} /></Profiler>);
    m.turn(10); m.turn(15); // React may render once more for the first unchanged state
    const renders = onRender.mock.calls.length;
    m.turn(20); m.turn(30); m.turn(40);
    expect(onRender.mock.calls.length).toBe(renders);
    expect(needle()).toBe('rotate(-40deg)');
  });
});

describe('when it goes away', () => {
  it('stops listening to the map', () => {
    const m = fakeMap(40);
    const { unmount } = render(<NorthButton map={m} />);
    unmount();
    expect(m.listeners('rotate')).toBe(0);
  });
});

describe('a press', () => {
  it('turns the map north up and moves nothing else, not as a hand would', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    fireEvent.click(button());
    // No centre, no zoom, and no originalEvent: the centre pin must not move (centrePin.js).
    expect(m.eases).toEqual([[{ bearing: 0, duration: 400, essential: true }, undefined]]);
  });

  it('jumps for people who ask for reduced motion', () => {
    h.reduced = true;
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    fireEvent.click(button());
    expect(m.eases[0][0].duration).toBe(0);
  });
});

describe('the focus', () => {
  it('goes to the map after a keyboard press, as the button is about to disappear', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    fireEvent.click(button(), { detail: 0 });
    expect(document.activeElement).toBe(m.getCanvas());
  });

  it('is left alone by a mouse or touch press', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    fireEvent.click(button(), { detail: 1 });
    expect(document.activeElement).not.toBe(m.getCanvas());
  });
});

describe('a press while the camera moves', () => {
  it('waits for the movement to end, then turns once, however often it was pressed', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    m.moving = true; // a flight to a Station
    fireEvent.click(button()); fireEvent.click(button());
    expect(m.eases).toEqual([]);
    m.end();
    expect(m.eases.map(([o]) => o.bearing)).toEqual([0]);
  });

  it('waits again if another movement has started by then', () => {
    const m = fakeMap(40);
    render(<NorthButton map={m} />);
    m.moving = true;
    fireEvent.click(button());
    m.fire('moveend'); // the first movement ended, but a hand already holds the map
    expect(m.eases).toEqual([]);
    m.end();
    expect(m.eases).toHaveLength(1);
  });

  it('leaves nothing waiting when it goes away', () => {
    const m = fakeMap(40);
    const { unmount } = render(<NorthButton map={m} />);
    m.moving = true;
    fireEvent.click(button());
    unmount();
    expect(m.listeners('moveend')).toBe(0);
    m.end();
    expect(m.eases).toEqual([]);
  });
});
