import { describe, it, expect } from 'vitest';
import { placeLabels, labelPriorities, LABEL_GAP_PX } from './labelPlacement';

const AREA = { left: 0, top: 0, right: 400, bottom: 800 };
const item = (x, y, extra = {}) => ({ x, y, w: 80, h: 20, ...extra });

describe('placeLabels', () => {
  it('puts a lone label above its stop, 20 px clear of it', () => {
    const [p] = placeLabels([item(200, 400)], AREA);
    expect(p).toEqual({ offset: [0, -(LABEL_GAP_PX + 10)], hidden: false });
  });

  it('prefers below when asked', () => {
    expect(placeLabels([item(200, 400, { below: true })], AREA)[0].offset).toEqual([0, LABEL_GAP_PX + 10]);
  });

  it('moves a colliding label to the next side: below, then right, then left', () => {
    const items = [item(200, 400), item(205, 400), item(210, 400), item(215, 400)];
    const out = placeLabels(items, AREA);
    expect(out.map((o) => o.hidden)).toEqual([false, false, false, false]);
    expect(out[0].offset).toEqual([0, -30]);
    expect(out[1].offset).toEqual([0, 30]);
    expect(out[2].offset[0]).toBeGreaterThan(0);
    expect(out[3].offset[0]).toBeLessThan(0);
  });

  it('hides a label that fits nowhere, and places it again when the stops spread out', () => {
    const crowd = [200, 203, 206, 209, 212].map((x) => item(x, 400));
    const out = placeLabels(crowd, AREA);
    expect(out.map((o) => o.hidden)).toEqual([false, false, false, false, true]);
    const zoomed = [200, 300, 400, 500, 600].map((x, k) => item(x - 100, 100 + k * 150));
    expect(placeLabels(zoomed, { ...AREA, right: 600 }).every((o) => !o.hidden)).toBe(true);
  });

  it('priority decides who keeps the best spot, not input order', () => {
    const out = placeLabels([item(200, 400, { priority: 3 }), item(200, 400, { priority: 0 })], AREA);
    expect(out[1].offset).toEqual([0, -30]);
    expect(out[0].offset).toEqual([0, 30]);
  });

  it('prefers a spot inside the visible area when one exists', () => {
    // Stop just under the top edge: above would be hidden behind the search bar.
    const [p] = placeLabels([item(200, 40)], { ...AREA, top: 30 });
    expect(p.offset).toEqual([0, 30]);
    // No spot is inside: take the first free one anyway.
    expect(placeLabels([item(200, 400)], { left: 0, top: 0, right: 10, bottom: 10 })[0].offset).toEqual([0, -30]);
  });
});

describe('labelPriorities', () => {
  const labels = [
    { role: 'board', legIndexes: [1], signs: ['entry'] },
    { role: 'transfer', legIndexes: [1, 3], signs: ['exit', 'entry'] },
    { role: 'alight', legIndexes: [3], signs: ['exit'] },
    { role: 'dest', legIndexes: [3], signs: ['exit'] },
  ];
  it('without a step: dest, then board, then the rest in order', () => {
    expect(labelPriorities(labels, null)).toEqual([2, 3, 3, 1]);
  });
  it('the current ride leg first', () => {
    expect(labelPriorities(labels, { legIndex: 3, kind: 'ride' })).toEqual([2, 0, 0, 0]);
  });
  it('a walk step favours only the entry of the next ride', () => {
    expect(labelPriorities(labels, { legIndex: 0, kind: 'walk' })).toEqual([0, 0, 3, 1]);
    expect(labelPriorities(labels, { legIndex: 2, kind: 'walk' })).toEqual([2, 0, 3, 1]);
  });
});
