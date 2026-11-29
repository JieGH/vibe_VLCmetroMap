import { describe, it, expect } from 'vitest';
import { placeLabels, groupStops, focusLeg, screenLength, collides, LABEL_GAP_PX } from './labelPlacement';

const AREA = { left: 0, top: 0, right: 400, bottom: 800 };
const space = (extra = {}) => ({ area: AREA, ...extra });
const item = (x, y, extra = {}) => ({ x, y, w: 80, h: 20, ...extra });
const stop = (x, sign, y = 100) => ({ x, y, sign });

describe('groupStops', () => {
  it('keeps stops 34 px or more apart on their own discs', () => {
    expect(groupStops([stop(0, 'entry'), stop(34, 'exit')]).map((g) => g.signs)).toEqual([['entry'], ['exit']]);
  });
  it('a Transfer shows exit then entry', () => {
    expect(groupStops([stop(0, 'entry'), stop(200, 'exit'), stop(205, 'entry'), stop(400, 'exit')]).map((g) => g.signs)).toEqual([['entry'], ['exit', 'entry'], ['exit']]);
  });
  it('a tiny hop shows entry then exit', () => {
    expect(groupStops([stop(0, 'entry'), stop(10, 'exit')])[0].signs).toEqual(['entry', 'exit']);
  });
  it('equal first and last signs show one sign', () => {
    expect(groupStops([stop(0, 'exit'), stop(5, 'entry'), stop(9, 'exit')])[0].signs).toEqual(['exit']);
  });
  it('groups only consecutive stops, and records the first stop of each group', () => {
    const g = groupStops([stop(0, 'entry'), stop(100, 'exit'), stop(2, 'entry')]);
    expect(g.map((x) => x.at)).toEqual([0, 1, 2]);
  });
  it('regroups with the radius: zoomed in the discs part, zoomed out they merge', () => {
    const at = (gap) => groupStops([stop(0, 'exit'), stop(gap, 'entry')]).length;
    expect([at(60), at(20)]).toEqual([2, 1]);
  });
});

describe('focusLeg', () => {
  it('is the leg itself for board and ride steps, the next ride for a walk, null on detail', () => {
    expect(focusLeg({ legIndex: 1, kind: 'board' }, [1, 3])).toBe(1);
    expect(focusLeg({ legIndex: 2, kind: 'ride' }, [1, 2])).toBe(2);
    expect(focusLeg({ legIndex: 0, kind: 'walk' }, [1, 3])).toBe(1);
    expect(focusLeg({ legIndex: 2, kind: 'walk' }, [1, 3])).toBe(3);
    expect(focusLeg({ legIndex: 4, kind: 'walk' }, [1, 3])).toBeNull();
    expect(focusLeg(null, [1])).toBeNull();
  });
});

describe('geometry helpers', () => {
  it('screenLength sums the segments; collides keeps 2 px apart', () => {
    expect(screenLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 14 }])).toBe(15);
    expect(collides({ l: 0, t: 0, r: 10, b: 10 }, { l: 11, t: 0, r: 20, b: 10 })).toBe(true);
    expect(collides({ l: 0, t: 0, r: 10, b: 10 }, { l: 12, t: 0, r: 20, b: 10 })).toBe(false);
  });
});

describe('placeLabels', () => {
  it('a lone label goes above its stop, clear of the disc', () => {
    expect(placeLabels([item(200, 400)], space())[0]).toEqual({ offset: [0, -(LABEL_GAP_PX + 10)], hidden: false });
    expect(placeLabels([item(200, 400)], { ...space(), scale: 1.5 })[0]).toEqual({ offset: [0, -(LABEL_GAP_PX * 1.5 + 10)], hidden: false });
  });

  it('a label that collides moves to the next side: below, right, left', () => {
    const out = placeLabels(Array.from({ length: 4 }, (_, k) => item(200 + k, 400)), space());
    expect(out[0].offset).toEqual([0, -36]);
    expect(out[1].offset).toEqual([0, 36]);
    expect(out[2].offset[0]).toBeGreaterThan(0);
    expect(out[3].offset[0]).toBeLessThan(0);
  });

  it('then to a diagonal when the four sides are taken', () => {
    const sides = [{ l: 195, r: 205, t: 354, b: 374 }, { l: 195, r: 205, t: 426, b: 446 }, { l: 262, r: 266, t: 395, b: 405 }, { l: 134, r: 138, t: 395, b: 405 }];
    const [o] = placeLabels([item(200, 400)], space({ obstacles: sides }));
    expect(o.offset[0]).toBeGreaterThan(0);
    expect(o.offset[1]).toBeLessThan(0);
  });

  it('hides a label that fits nowhere, and shows it when the stops spread out', () => {
    const crowd = Array.from({ length: 9 }, (_, k) => item(200 + k, 400));
    const packed = placeLabels(crowd, space());
    expect([packed[0].hidden, packed.at(-1).hidden]).toEqual([false, true]);
    const spread = crowd.map((it, k) => ({ ...it, x: 40 + (k % 3) * 160, y: 100 + Math.floor(k / 3) * 200 }));
    expect(placeLabels(spread, space()).every((o) => !o.hidden)).toBe(true);
  });

  it('obstacles (discs, the blue dot, fixed UI) block candidates', () => {
    const above = { l: 160, r: 240, t: 354, b: 374 };
    expect(placeLabels([item(200, 400)], space({ obstacles: [above] }))[0].offset).toEqual([0, 36]);
    const all = [{ l: 0, r: 400, t: 300, b: 500 }];
    expect(placeLabels([item(200, 400)], space({ obstacles: all }))[0].hidden).toBe(true);
  });

  it('priority decides who keeps the best spot, not input order', () => {
    const out = placeLabels([item(200, 400, { priority: 3 }), item(200, 400, { priority: 0 })], space());
    expect(out[1].offset).toEqual([0, -36]);
    expect(out[0].offset).toEqual([0, 36]);
  });

  it('a stop on screen needs a candidate fully on screen, a stop off screen takes any', () => {
    const [on] = placeLabels([item(200, 20)], space());
    expect(on.offset).toEqual([0, 36]); // above would leave the map
    const [off] = placeLabels([item(200, -50)], space());
    expect(off).toEqual({ offset: [0, -36], hidden: false });
  });

  it('`sides` limits the candidates: a badge on the route has only its centre', () => {
    const blocker = { l: 150, r: 250, t: 380, b: 420 };
    expect(placeLabels([item(200, 400, { sides: ['center'] })], space())[0].offset).toEqual([0, 0]);
    expect(placeLabels([item(200, 400, { sides: ['center'] })], space({ obstacles: [blocker] }))[0].hidden).toBe(true);
  });

  it('a `must` label never hides: it takes the least overlapping candidate', () => {
    const wall = [{ l: 0, r: 400, t: 300, b: 500 }, { l: 150, r: 250, t: 200, b: 300 }];
    const [o] = placeLabels([item(200, 400, { must: true })], space({ obstacles: wall }));
    expect(o.hidden).toBe(false);
    expect(placeLabels([item(200, 400)], space({ obstacles: wall }))[0].hidden).toBe(true);
  });
});
