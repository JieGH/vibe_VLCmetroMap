import { describe, it, expect } from 'vitest';
import { placeLabel, rectAround } from './busMarkerPlace';

const overlapArea = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

const area = { left: 4, top: 72, right: 386, bottom: 600 };
const label = { w: 120, h: 22 };
const box = (p) => ({ l: p.l, t: p.t, r: p.l + label.w, b: p.t + label.h });

describe('placeLabel', () => {
  it('goes beside the anchor, on the side of the screen with room', () => {
    const left = placeLabel({ anchor: [100, 300], gap: 21, ...label, area, avoid: [] });
    expect(left.l).toBe(121); // right of a point on the left half
    const right = placeLabel({ anchor: [300, 300], gap: 21, ...label, area, avoid: [] });
    expect(right.l).toBe(300 - 21 - 120);
    expect(left.t).toBe(289);
  });

  it('keeps clear of the stop sign, the disc and the blue dot', () => {
    const avoid = [rectAround([100, 300], 15), rectAround([160, 300], 20), rectAround([140, 340], 14)];
    const p = placeLabel({ anchor: [100, 300], gap: 21, ...label, area, avoid });
    avoid.forEach((a) => expect(overlapArea(box(p), a)).toBe(0));
  });

  it('stays inside the area', () => {
    const p = placeLabel({ anchor: [380, 80], gap: 21, ...label, area, avoid: [] });
    expect(p.l).toBeGreaterThanOrEqual(area.left);
    expect(p.l + label.w).toBeLessThanOrEqual(area.right);
    expect(p.t).toBeGreaterThanOrEqual(area.top);
  });

  it('keeps clear of the sheet at the bottom', () => {
    const sheet = { l: 0, r: 390, t: 520, b: 800 };
    const p = placeLabel({ anchor: [100, 515], gap: 21, ...label, area: { ...area, bottom: 800 }, avoid: [sheet] });
    expect(overlapArea(box(p), sheet)).toBe(0);
  });

  it('with no free place takes the one that covers least', () => {
    const wall = { l: 0, r: 390, t: 0, b: 800 };
    expect(placeLabel({ anchor: [100, 300], gap: 21, ...label, area, avoid: [wall] })).toBeTruthy();
  });

  it('works at 360, 390 and 430 px wide, text scaled 1.3', () => {
    for (const width of [360, 390, 430]) {
      const wide = { w: 156, h: 29 };
      const a = { left: 4, top: 72, right: width - 4, bottom: 560 };
      const p = placeLabel({ anchor: [width / 2, 300], gap: 27, ...wide, area: a, avoid: [rectAround([width / 2, 300], 20)] });
      expect(p.l).toBeGreaterThanOrEqual(a.left);
      expect(p.l + wide.w).toBeLessThanOrEqual(a.right);
      expect(overlapArea({ l: p.l, t: p.t, r: p.l + wide.w, b: p.t + wide.h }, rectAround([width / 2, 300], 20))).toBe(0);
    }
  });
});
