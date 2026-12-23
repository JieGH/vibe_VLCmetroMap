// Keeps the first flight in view where it is when the list changes under the finger (an update, a turned phone).
// Safari has no overflow-anchor, and Chrome's does not follow a row that left, so this is done by hand.
const ROWS = 5; // the first flights in view, so the next one can stand in when the first has left

/** `snap`: [{ key, offset }] of the first flights in view; `tops`: Map key -> offset now. Returns how far to scroll. */
export function placeDelta(snap, tops) {
  for (const { key, offset } of snap) if (tops.has(key)) return tops.get(key) - offset;
  return 0;
}

const rowsOf = (list) => [...list.querySelectorAll('[data-key]')];

/** Null when the list is not shown (nothing to measure); [] at the top, where the list should follow its new flights. */
export function capture(list) {
  if (!list.clientHeight) return null;
  if (list.scrollTop === 0) return [];
  const rows = rowsOf(list);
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
