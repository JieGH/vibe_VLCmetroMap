// Where the bus marker's label goes (#192): beside its anchor, on the side with room, never over the stop sign, the disc, the
// blue dot or the fixed UI. Pure: pixels in, pixels out; cheap enough to run on every map move.
export const rectAround = ([x, y], half) => ({ l: x - half, r: x + half, t: y - half, b: y + half });
const overlapArea = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const OUTSIDE_WEIGHT = 400; // a pixel outside the area costs more than a pixel over another thing

/**
 * @param {{anchor: [number, number], gap: number, w: number, h: number, area: {left, top, right, bottom}, avoid: {l, r, t, b}[]}} p
 *   `gap` is the distance from the anchor to the label's edge (the anchor's radius plus a margin)
 * @returns {{l: number, t: number}} the label's top-left corner
 */
export const placeLabel = ({ anchor: [x, y], gap, w, h, area, avoid }) => {
  const at = { right: [x + gap, y - h / 2], left: [x - gap - w, y - h / 2], above: [x - w / 2, y - gap - h], below: [x - w / 2, y + gap] };
  const order = x > (area.left + area.right) / 2 ? ['left', 'above', 'below', 'right'] : ['right', 'above', 'below', 'left'];
  let best = null;
  for (const side of order) {
    const [l, t] = at[side];
    const box = { l, t, r: l + w, b: t + h };
    const out = Math.max(0, area.left - l) + Math.max(0, box.r - area.right) + Math.max(0, area.top - t) + Math.max(0, box.b - area.bottom);
    const cost = avoid.reduce((sum, a) => sum + overlapArea(box, a), 0) + out * OUTSIDE_WEIGHT;
    if (!best || cost < best.cost) best = { cost, l, t };
    if (cost === 0) break;
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  return { l: clamp(best.l, area.left, area.right - w), t: clamp(best.t, area.top, area.bottom - h) }; // a few pixels off the edge: slide in
};
