// Screen logic of the Journey Overlay's markers: which stops share a sign disc, and where each text, line badge and
// the Destination pill goes so none covers another, a disc, the blue dot or the fixed UI. Pure: pixels in, pixels out.

/** Stops this close on screen, consecutive in journey order, share one disc. */
export const DISC_GROUP_PX = 34;
/** Edge of a label to its stop: the disc's half size plus about 14 px. */
export const LABEL_GAP_PX = 26;
const SEP_PX = 2;

const SIDES = ['above', 'below', 'right', 'left', 'aboveRight', 'aboveLeft', 'belowRight', 'belowLeft'];

/**
 * Groups consecutive stops closer than `radius` to the group's first stop. Each group's signs are those of its first
 * and last stop in travel order: [exit, entry] at a Transfer, one sign when equal, [entry, exit] for a tiny hop.
 * @param {{x: number, y: number, sign: 'entry'|'exit'}[]} stops in travel order
 * @returns {{x: number, y: number, at: number, signs: string[]}[]} `at` is the index of the group's first stop
 */
export const groupStops = (stops, radius = DISC_GROUP_PX) => {
  const groups = [];
  stops.forEach((s, i) => {
    const g = groups.at(-1);
    if (g && Math.hypot(s.x - g.x, s.y - g.y) < radius) g.last = s.sign;
    else groups.push({ x: s.x, y: s.y, at: i, first: s.sign, last: s.sign });
  });
  return groups.map(({ x, y, at, first, last }) => ({ x, y, at, signs: first === last ? [first] : [first, last] }));
};

/** The Ride Leg a trip step is about: a walk step looks ahead to the next ride. null on detail or when none is left. */
export const focusLeg = (step, rideLegs) => {
  if (!step) return null;
  if (step.kind !== 'walk') return step.legIndex;
  return rideLegs.find((i) => i > step.legIndex) ?? null;
};

/** True when two rects overlap or are closer than 2 px. */
export const collides = (a, b) => a.l < b.r + SEP_PX && b.l < a.r + SEP_PX && a.t < b.b + SEP_PX && b.t < a.b + SEP_PX;
/** Length of a polyline of screen points. */
export const screenLength = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const within = (area, r) => r.l >= area.left && r.r <= area.right && r.t >= area.top && r.b <= area.bottom;
const onScreen = (area, x, y) => x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;

const offsetOf = (side, w, h, gap) => {
  const dx = w / 2 + gap;
  const dy = h / 2 + gap;
  const dd = gap * 0.7; // a diagonal sits closer to its stop than a side does
  return {
    center: [0, 0], above: [0, -dy], below: [0, dy], right: [dx, 0], left: [-dx, 0],
    aboveRight: [w / 2 + dd, -(h / 2 + dd)], aboveLeft: [-(w / 2 + dd), -(h / 2 + dd)], belowRight: [w / 2 + dd, h / 2 + dd], belowLeft: [-(w / 2 + dd), h / 2 + dd],
  }[side];
};

/**
 * Places labels in priority order (ties: input order). Per label the first candidate side that is free and, while its
 * stop is on screen, fully inside `area` wins. A label with `must` that fits nowhere takes the least overlapping
 * candidate; any other is hidden.
 * @param {{x: number, y: number, w: number, h: number, priority?: number, sides?: string[], gap?: number, must?: boolean}[]} items
 *   stop position and label size in px; `sides` defaults to the eight around the stop
 * @param {{area: {left: number, top: number, right: number, bottom: number}, obstacles?: {l: number, t: number, r: number, b: number}[], scale?: number}} space
 *   `area` is the visible map; `obstacles` are discs, the blue dot and the fixed UI over the map; `scale` grows the default gap
 * @returns {{offset: [number, number], hidden: boolean}[]} offset of the label centre from its stop, aligned to `items`
 */
export const placeLabels = (items, { area, obstacles = [], scale = 1 }) => {
  const taken = [...obstacles];
  const out = new Array(items.length);
  items.map((it, k) => [it, k]).sort(([a, i], [b, j]) => (a.priority ?? 0) - (b.priority ?? 0) || i - j).forEach(([it, k]) => {
    const { x, y, w, h, gap = LABEL_GAP_PX * scale } = it;
    const stopOn = onScreen(area, x, y);
    const cands = (it.sides ?? SIDES).map((side) => {
      const offset = offsetOf(side, w, h, gap);
      return { offset, r: { l: x + offset[0] - w / 2, r: x + offset[0] + w / 2, t: y + offset[1] - h / 2, b: y + offset[1] + h / 2 } };
    });
    const ok = (c) => !stopOn || within(area, c.r);
    let pick = cands.find((c) => ok(c) && !taken.some((t) => collides(t, c.r)));
    if (!pick && it.must) {
      const cost = (c) => taken.reduce((sum, t) => sum + overlap(t, c.r), 0);
      const pool = cands.filter(ok);
      pick = (pool.length ? pool : cands).reduce((best, c) => (cost(c) < cost(best) ? c : best));
    }
    if (pick) taken.push(pick.r);
    out[k] = { offset: pick ? pick.offset : [0, 0], hidden: !pick };
  });
  return out;
};
