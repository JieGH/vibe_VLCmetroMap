// Pure maths for the route reveal. No DOM, no map. Coordinates are [x, y] pairs; "cum" is cumulative distance.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (t) => { const x = clamp(t); return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2; };
export const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
/** Inverse of ease: the progress at which the eased head has covered fraction y of the line. */
export const easeInv = (y) => { const v = clamp(y); return v < 0.5 ? Math.cbrt(v / 4) : 1 - Math.cbrt((1 - v) * 2) / 2; };
/** Progress (0..1) at which the head reaches distance d on a line of length L. A dot is "reached" from here on. */
export const dotReach = (d, L) => (L > 0 ? easeInv(d / L) : 0);

/** Metres between two [lng, lat] points (equirectangular, fine at city scale). */
export const metres = (a, b) => {
  const dx = (a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180) * 111320;
  const dy = (a[1] - b[1]) * 110540;
  return Math.hypot(dx, dy);
};
export const validPoint = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
/** Drops NaN / non-finite / malformed points and consecutive duplicates. */
export const cleanCoords = (pts) => {
  const out = [];
  for (const p of Array.isArray(pts) ? pts : []) {
    if (!validPoint(p)) continue;
    const q = out[out.length - 1];
    if (q && q[0] === p[0] && q[1] === p[1]) continue;
    out.push([p[0], p[1]]);
  }
  return out;
};
/** cum[i] = metres from pts[0] to pts[i]. */
export const cumulative = (pts, dist = metres) => {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return cum;
};
/** Index i of the segment [i, i+1] containing distance d (last segment for d past the end). */
export const segIndex = (cum, d) => {
  let lo = 0; let hi = Math.max(0, cum.length - 2);
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= d) lo = m; else hi = m - 1; }
  return lo;
};
/** Point at distance d along the line, clamped to its ends. */
export const pointAt = (pts, cum, d) => {
  if (!pts.length) return null;
  if (pts.length === 1) return [pts[0][0], pts[0][1]];
  const a = clamp(d, 0, cum[cum.length - 1]); const i = segIndex(cum, a);
  const span = cum[i + 1] - cum[i]; const t = span > 0 ? clamp((a - cum[i]) / span) : 0;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
};
/** The part of the line between distances d0 and d1, as points. Empty when the range is empty. */
export const sliceAt = (pts, cum, d0, d1) => {
  const L = cum[cum.length - 1] ?? 0; const a = clamp(d0, 0, L); const b = clamp(d1, 0, L);
  if (pts.length < 2 || b <= a) return [];
  const i0 = segIndex(cum, a); const i1 = segIndex(cum, b);
  const out = [pointAt(pts, cum, a)];
  for (let i = i0 + 1; i <= i1; i++) if (cum[i] > a && cum[i] < b) out.push(pts[i]);
  out.push(pointAt(pts, cum, b));
  return out;
};
/** Distance along the line of the point nearest to c, searching only at or after distance `from` (keeps a loop line in order). */
export const nearestAlong = (pts, cum, c, from = 0) => {
  let best = Infinity; let at = null; const cl = Math.cos(c[1] * Math.PI / 180);
  for (let k = 0; k < pts.length - 1; k++) {
    if (cum[k + 1] < from) continue;
    const ax = pts[k][0] * cl; const ay = pts[k][1]; const dx = pts[k + 1][0] * cl - ax; const dy = pts[k + 1][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? clamp(((c[0] * cl - ax) * dx + (c[1] - ay) * dy) / len2) : 0;
    const d = cum[k] + t * (cum[k + 1] - cum[k]);
    if (d < from) continue;
    const e = Math.hypot(ax + dx * t - c[0] * cl, ay + dy * t - c[1]);
    if (e < best) { best = e; at = d; }
  }
  return at;
};
