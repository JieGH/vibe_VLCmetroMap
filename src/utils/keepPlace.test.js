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
  it('keeps the next flight in view when the first one left', () => {
    const snap = capture(makeList(['A', 'B', 'C'], { A: 100, B: 150, C: 200 }, 100));
    expect(snap.map((r) => r.key)).toEqual(['A', 'B', 'C']);
    const after = makeList(['B', 'C'], { B: 100, C: 150 }, 100); // A left, so B sits where A was
    restore(after, snap);
    expect(after.scrollTop).toBe(50); // B stood 50 below the top of the list and now stands at 0
  });

  it('remembers enough flights that the place survives when many leave at once', () => {
    const keys = Array.from({ length: 60 }, (_, i) => `F${i}`);
    const tops = Object.fromEntries(keys.map((k, i) => [k, i * 50]));
    const snap = capture(makeList(keys, tops, 100));
    expect(snap.length).toBe(40);
    const rest = keys.slice(10); // the first ten, all in or near view, are gone
    const after = makeList(rest, Object.fromEntries(rest.map((k, i) => [k, i * 50])), 100);
    restore(after, snap);
    expect(after.scrollTop).toBe(100 - 500);
  });

  it('counts a row whose bottom is exactly at the heading as out of view, and one a pixel below as in view', () => {
    // scrollTop 50: A spans 0-50, so its bottom is at the list top (100); B is the first one in view
    expect(capture(makeList(['A', 'B'], { A: 0, B: 50 }, 50)).map((r) => r.key)).toEqual(['B']);
    expect(capture(makeList(['A', 'B'], { A: 0, B: 50 }, 49)).map((r) => r.key)).toEqual(['A', 'B']);
  });

  it('says nothing for a list with no rows, so the earlier place stays for when the data comes back', () => {
    expect(capture(makeList([], {}, 0))).toBeNull();
  });
});
