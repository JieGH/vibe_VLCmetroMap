// Keeps the first flight in view where it is when the list changes under the finger (an update, a turned phone).
// Safari has no overflow-anchor, and Chrome's does not follow a row that left, so this is done by hand.
import { useEffect, useLayoutEffect, useRef } from 'react';

const ROWS = 40; // the flights from the first in view down, so one is still there when many leave at once (a morning wave of departures)

/** `snap`: [{ key, offset }] of the first flights in view; `tops`: Map key -> offset now. Returns how far to scroll. */
export function placeDelta(snap, tops) {
  for (const { key, offset } of snap) if (tops.has(key)) return tops.get(key) - offset;
  return 0;
}

const rowsOf = (list) => [...list.querySelectorAll('[data-key]')];

/** Null when the list is not shown or has no rows (nothing to measure); [] at the top, where the list should follow its new flights. */
export function capture(list) {
  if (!list.clientHeight) return null;
  const rows = rowsOf(list);
  if (!rows.length) return null; // no data for a moment: the earlier place is kept for when it comes back
  if (list.scrollTop === 0) return [];
  const top = list.getBoundingClientRect().top + (list.querySelector('.fb-head-row')?.offsetHeight ?? 0);
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) { // rows run top to bottom, so the first one under the heading is found by halving
    const mid = (lo + hi) >> 1;
    if (rows[mid].getBoundingClientRect().bottom > top) hi = mid; else lo = mid + 1;
  }
  const listTop = list.getBoundingClientRect().top;
  return rows.slice(lo, lo + ROWS).map((r) => ({ key: r.dataset.key, offset: r.getBoundingClientRect().top - listTop }));
}

export function restore(list, snap) {
  if (!snap?.length || !list.clientHeight) return;
  const listTop = list.getBoundingClientRect().top;
  const tops = new Map(rowsOf(list).map((r) => [r.dataset.key, r.getBoundingClientRect().top - listTop]));
  const delta = placeDelta(snap, tops);
  if (delta) list.scrollTop += delta;
}

/**
 * Keeps `ref`'s list where the finger left it. The scroll listener keeps the snapshot current, so nothing is measured while rendering;
 * `signature` (the flights shown and the open one) says when the rows changed, and a new `query` starts at the top, because the flights the finger was on may not be in it.
 */
export function useKeepPlace(ref, signature, query) {
  const snap = useRef([]);
  useLayoutEffect(() => { restore(ref.current, snap.current); }, [ref, signature]);
  useLayoutEffect(() => { snap.current = []; ref.current.scrollTop = 0; }, [ref, query]);
  useEffect(() => {
    const el = ref.current;
    const save = () => { snap.current = capture(el) ?? snap.current; };
    // A turned phone or a switch back to this list lays the rows out again; the width is what moves the rows.
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      restore(el, snap.current);
    });
    el.addEventListener('scroll', save, { passive: true });
    ro.observe(el);
    return () => { el.removeEventListener('scroll', save); ro.disconnect(); };
  }, [ref]);
}
