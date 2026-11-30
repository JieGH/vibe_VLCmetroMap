import { describe, it, expect } from 'vitest';
import { newMotion, stepMotion, stepSide, frameDtMs, HELD_FADE_MS } from './busMarkerMotion';

const est = (over = {}) => ({ depId: 'd1', along: 1000, held: false, kind: 'disc', stretch: null, ...over });
const at = (mem, e, nowMs, over = {}) => stepMotion(mem, e, { nowMs, dtMs: 1000, boardAlong: 4000, reduced: false, ...over });

describe('forward-only glide', () => {
  it('shows the first position at once', () => {
    const { view } = at(newMotion(), est(), 0);
    expect(view.along).toBe(1000);
    expect(view.moving).toBe(false);
  });

  it('glides toward a position ahead, never past it, and says it is still moving', () => {
    let { mem } = at(newMotion(), est(), 0);
    let r = at(mem, est({ along: 1100 }), 1000, { dtMs: 1000 });
    expect(r.view.along).toBeGreaterThan(1000);
    expect(r.view.along).toBeLessThan(1100);
    expect(r.view.moving).toBe(true);
    for (let t = 2000; t < 8000; t += 1000) r = at(r.mem, est({ along: 1100 }), t);
    expect(r.view.along).toBe(1100);
    expect(r.view.moving).toBe(false);
  });

  it('moves in steps with reduced motion', () => {
    const { mem } = at(newMotion(), est(), 0);
    const r = at(mem, est({ along: 1100 }), 1000, { reduced: true });
    expect(r.view.along).toBe(1100);
    expect(r.view.moving).toBe(false);
  });

  it('catches up at once after a long gap (the page was hidden)', () => {
    const { mem } = at(newMotion(), est(), 0);
    expect(at(mem, est({ along: 1500 }), 90000, { dtMs: 90000 }).view.along).toBe(1500);
  });

  it('never goes backwards for the same departure', () => {
    const { mem } = at(newMotion(), est({ along: 1200 }), 0);
    expect(at(mem, est({ along: 1100 }), 1000).view.along).toBe(1200);
  });

  it('a new departure starts where its estimate is', () => {
    const { mem } = at(newMotion(), est({ along: 3000 }), 0);
    expect(at(mem, est({ depId: 'd2', along: 500 }), 1000).view.along).toBe(500);
  });

  it('never passes the boarding stop', () => {
    expect(at(newMotion(), est({ along: 4300 }), 0).view.along).toBe(4000);
  });

  it('no estimate: no position, and the memory is forgotten', () => {
    const { mem } = at(newMotion(), est({ along: 3000 }), 0);
    const r = at(mem, est({ along: null }), 1000);
    expect(r.view.along).toBeNull();
    expect(at(r.mem, est({ along: 200 }), 2000).view.along).toBe(200);
  });
});

describe('the stretch', () => {
  const far = (stretch, along = 1500, over = {}) => est({ kind: 'stretch', along, stretch, ...over });

  it('is the estimate\'s stretch, clipped to the route', () => {
    expect(at(newMotion(), far([624, 2376]), 0).view.stretch).toEqual([624, 2376]);
    expect(at(newMotion(), far([3000, 5000], 3500), 0).view.stretch[1]).toBe(4000);
  });

  it('its tail never goes below the furthest start drawn for this departure', () => {
    let r = at(newMotion(), far([624, 2376]), 0);
    r = at(r.mem, far([500, 2300]), 1000);
    expect(r.view.stretch).toEqual([624, 2300]);
    r = at(r.mem, far([900, 2700], 1800), 2000);
    expect(r.view.stretch[0]).toBe(900);
    r = at(r.mem, far([700, 2600]), 3000);
    expect(r.view.stretch[0]).toBe(900);
  });

  it('a stretch after a disc does not start behind the disc', () => {
    let r = at(newMotion(), est({ along: 2400 }), 0);
    r = at(r.mem, far([800, 2500], 2400), 1000);
    expect(r.view.stretch[0]).toBe(2400);
  });

  it('keeps that floor through a result with no position, but not for another departure', () => {
    let r = at(newMotion(), est({ along: 2400 }), 0);
    r = at(r.mem, est({ along: null }), 1000);
    expect(r.view.along).toBeNull();
    r = at(r.mem, far([800, 2500], 2400), 2000);
    expect(r.view.stretch[0]).toBe(2400);
    r = at(r.mem, far([800, 2500], 2400, { depId: 'd2' }), 3000);
    expect(r.view.stretch[0]).toBe(800);
  });

  it('is never crossed: when the floor passes its end it runs from the floor and is zero-length', () => {
    let r = at(newMotion(), est({ along: 3000 }), 0);
    r = at(r.mem, far([600, 2000], 1300), 1000);
    expect(r.view.stretch).toEqual([3000, 3000]);
  });
});

describe('a held dot', () => {
  it('fades after 20 s held and comes back at once when it moves', () => {
    expect(HELD_FADE_MS).toBe(20000);
    let r = at(newMotion(), est({ held: true }), 0);
    expect(r.view.faded).toBe(false);
    r = at(r.mem, est({ held: true }), 19999);
    expect(r.view.faded).toBe(false);
    r = at(r.mem, est({ held: true }), 20001);
    expect(r.view.faded).toBe(true);
    r = at(r.mem, est({ held: false }), 21000);
    expect(r.view.faded).toBe(false);
  });
});

describe('the side of the disc beside the stop sign', () => {
  const score = (sign) => (sign > 0 ? 10 : 5); // +1 is the better side

  it('stays on the map side while far, steps aside when within 44 px, fully at 26 px', () => {
    expect(stepSide(0, 60, score)).toEqual({ side: 0, shift: 0 });
    expect(stepSide(0, 44, score)).toEqual({ side: 0, shift: 0 });
    const mid = stepSide(0, 35, score);
    expect(mid.side).toBe(1);
    expect(mid.shift).toBeGreaterThan(0);
    expect(mid.shift).toBeLessThan(1);
    expect(stepSide(0, 26, score)).toEqual({ side: 1, shift: 1 });
  });

  it('keeps its side while it lasts, even when the other scores better', () => {
    expect(stepSide(-1, 30, score).side).toBe(-1);
  });

  it('lets the side go once clear', () => {
    expect(stepSide(-1, 50, score)).toEqual({ side: 0, shift: 0 });
  });
});

describe('the time a frame glides for', () => {
  it('is the real gap while it animates, but a frame after an idle tick, not the idle second', () => {
    expect(frameDtMs(16, true)).toBe(16);
    expect(frameDtMs(1000, true)).toBe(1000);
    expect(frameDtMs(1000, false)).toBe(16);
    expect(frameDtMs(5, false)).toBe(5);
  });

  it('is the whole gap after a long one, which catches up at once, and nothing at the very first frame', () => {
    expect(frameDtMs(90000, false)).toBe(90000);
    expect(frameDtMs(null, false)).toBe(Infinity);
  });

  it('a 300 m jump after an idle tick glides: the first frame covers a frame, not 300 m', () => {
    const { mem } = at(newMotion(), est({ along: 1000 }), 0);
    const r = stepMotion(mem, est({ along: 1300 }), { nowMs: 1000, dtMs: frameDtMs(1000, false), boardAlong: 4000, reduced: false });
    expect(r.view.along).toBeGreaterThan(1000);
    expect(r.view.along).toBeLessThan(1010);
    expect(r.view.moving).toBe(true);
  });
});
