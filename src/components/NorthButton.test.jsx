// @vitest-environment jsdom
import React, { Profiler } from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import NorthButton from './NorthButton';

const h = vi.hoisted(() => ({ reduced: false }));
vi.mock('../utils/reducedMotion', () => ({ reducedMotion: () => h.reduced }));

const fakeMap = (bearing = 0) => {
  const on = {};
  const m = {
    bearing, eases: [],
    on: (n, f) => { (on[n] ??= new Set()).add(f); }, off: (n, f) => on[n]?.delete(f),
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
