// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { placeDelta, capture, restore } from './keepPlace';

describe('placeDelta', () => {
  it('scrolls by how far the first flight in view moved', () => {
    const snap = [{ key: 'A', offset: 30 }, { key: 'B', offset: 80 }];
    expect(placeDelta(snap, new Map([['A', 90], ['B', 140]]))).toBe(60);
  });
  it('falls back to the next flight when the first one left', () => {
    const snap = [{ key: 'A', offset: 30 }, { key: 'B', offset: 80 }];
    expect(placeDelta(snap, new Map([['B', 20]]))).toBe(-60);
  });
  it('stays put when none of them is left, or nothing was in view', () => {
    expect(placeDelta([{ key: 'A', offset: 30 }], new Map([['Z', 5]]))).toBe(0);
    expect(placeDelta([], new Map([['Z', 5]]))).toBe(0);
  });
});

// jsdom has no layout: each row is placed by a table of tops, the list stands at 100.
const makeList = (keys, tops, scrollTop) => {
  const list = document.createElement('div');
  Object.defineProperty(list, 'clientHeight', { value: 300, configurable: true });
  Object.defineProperty(list, 'scrollTop', { value: scrollTop, writable: true });
  list.getBoundingClientRect = () => ({ top: 100 });
  for (const k of keys) {
    const r = document.createElement('div');
    r.dataset.key = k;
    r.getBoundingClientRect = () => ({ top: 100 + tops[k] - list.scrollTop, bottom: 100 + tops[k] + 50 - list.scrollTop });
    list.append(r);
  }
  return list;
};

describe('capture and restore', () => {
  it('keeps the first flight in view where it was when flights are added above it', () => {
    const before = makeList(['A', 'B', 'C', 'D'], { A: 0, B: 50, C: 100, D: 150 }, 60);
    const snap = capture(before);
    expect(snap[0]).toEqual({ key: 'B', offset: -10 });
    const after = makeList(['X', 'Y', 'A', 'B', 'C', 'D'], { X: 0, Y: 50, A: 100, B: 150, C: 200, D: 250 }, 60);
    restore(after, snap);
    expect(after.scrollTop).toBe(160);
  });
  it('does nothing at the top of the list, and says nothing about a list that is not shown', () => {
    expect(capture(makeList(['A'], { A: 0 }, 0))).toEqual([]);
    const hidden = makeList(['A'], { A: 0 }, 40);
    Object.defineProperty(hidden, 'clientHeight', { value: 0, configurable: true });
    expect(capture(hidden)).toBeNull();
  });
});
