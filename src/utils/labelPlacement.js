// Greedy placement of the Journey Overlay's name pills so they do not cover each other. Pure: pixels in, offsets out.
/** A label sits this far from its stop (edge to stop), clear of the ring dot and the line. */
export const LABEL_GAP_PX = 20;
const SEP_PX = 2;

const hit = (a, b) => a.l < b.r + SEP_PX && b.l < a.r + SEP_PX && a.t < b.b + SEP_PX && b.t < a.b + SEP_PX;
const inside = (area, r) => Boolean(area) && r.l >= area.left && r.r <= area.right && r.t >= area.top && r.b <= area.bottom;

/**
 * Which labels come first: those of the current step's leg, then the Destination, the first boarding, the rest in journey order.
 * A walk step favours only the entry of the next ride. `step` is {legIndex, kind} or null.
 * @returns {number[]} one priority per label, lower first
 */
export const labelPriorities = (labels, step) => {
  let focus = null;
  if (step && step.kind === 'walk') {
    const later = labels.flatMap((l) => l.legIndexes ?? []).filter((k) => k > step.legIndex);
    focus = later.length ? Math.min(...later) : null;
  } else if (step) focus = step.legIndex;
  return labels.map((l) => {
    if (focus != null && l.legIndexes?.includes(focus) && (step.kind !== 'walk' || l.signs?.includes('entry'))) return 0;
    return l.role === 'dest' ? 1 : l.role === 'board' ? 2 : 3;
  });
};

/**
 * Places labels in priority order (ties: input order). Candidates: above, below, right, left of the stop (below first
 * when `below`). Takes the first that is free of placed labels and fully inside `area`, else the first free one,
 * else hides the label.
 * @param {{x: number, y: number, w: number, h: number, priority?: number, below?: boolean}[]} items stop position (px) and label size
 * @param {{left: number, top: number, right: number, bottom: number}|null} area the part of the map the user can see
 * @returns {{offset: [number, number], hidden: boolean}[]} centre offset from the stop, aligned to `items`
 */
export const placeLabels = (items, area) => {
  const placed = [];
  const out = new Array(items.length);
  items.map((it, k) => [it, k]).sort(([a, i], [b, j]) => (a.priority ?? 0) - (b.priority ?? 0) || i - j).forEach(([it, k]) => {
    const { x, y, w, h } = it;
    const at = { above: [0, -(LABEL_GAP_PX + h / 2)], below: [0, LABEL_GAP_PX + h / 2], right: [LABEL_GAP_PX + w / 2, 0], left: [-(LABEL_GAP_PX + w / 2), 0] };
    const free = (it.below ? ['below', 'above', 'right', 'left'] : ['above', 'below', 'right', 'left'])
      .map((name) => ({ offset: at[name], r: { l: x + at[name][0] - w / 2, r: x + at[name][0] + w / 2, t: y + at[name][1] - h / 2, b: y + at[name][1] + h / 2 } }))
      .filter((c) => !placed.some((p) => hit(p, c.r)));
    const pick = free.find((c) => inside(area, c.r)) ?? free[0];
    if (pick) placed.push(pick.r);
    out[k] = { offset: pick ? pick.offset : at.above, hidden: !pick };
  });
  return out;
};
