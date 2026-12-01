import { describe, it, expect } from 'vitest';
import { estimateBus } from './busPosition';

// A straight route, 250 m a minute: 20 min over 5000 m, the boarding stop at 4000 m (minute 16).
const route = { anchors: [[0, 0], [5000, 20]], boardAlong: 4000, stops: [500, 1500, 2500, 3500, 4000].map((along) => ({ along })) };
const s = (seconds) => seconds * 1000;
const row = (seen, target) => ({ seenMs: s(seen), targetMs: s(target) });
const fix = (along, fixTime) => ({ along, fixTimeMs: s(fixTime) });
// 10 min out at t=0: the countdown puts the bus 2500 m before the stop, at 1500 m.
const run = ({ now, rows = [row(0, 600)], fixes = [], prev = null, scheduled = 1000 }) =>
  estimateBus({ route, departure: { id: 'd1', scheduledMs: scheduled == null ? null : s(scheduled) }, rows, fixes, nowMs: s(now), prev });

describe('Arrival', () => {
  it('places the bus where the countdown says, as a stretch over 5 min', () => {
    const r = run({ now: 0 });
    expect(r).toMatchObject({ source: 'arrival', kind: 'stretch', uncertaintyM: 366, minutes: 10, stopsAway: 3, ended: false, held: false });
    expect(r.along).toBeCloseTo(2020, 0);
    expect(r.stretch[0]).toBeCloseTo(1654, 0);
    expect(r.stretch[1]).toBeCloseTo(2386, 0);
  });

  it('keeps the full stretch, clipped to the route, whatever was drawn before', () => {
    const prev = run({ now: 30, fixes: [fix(2400, 30)], rows: [row(25, 600)] }); // a GPS dot at 2400
    const r = run({ now: 40, rows: [row(35, 600)], prev });
    expect(r.kind).toBe('stretch');
    expect(r.along).toBeGreaterThanOrEqual(2400); // the dot stays held
    expect(r.stretch[0]).toBeCloseTo(1786, -1); // 2152 - 366, not pushed up to the dot
    const near = run({ now: 340, rows: [row(335, 600)], prev: null });
    expect(near.stretch === null || near.stretch[1] <= 4000).toBe(true);
    const shortRoute = { anchors: [[0, 0], [5000, 20]], boardAlong: 1500, stops: [{ along: 1500 }] }; // the bus is 314 m from the start with a 366 m band
    const edge = estimateBus({ route: shortRoute, departure: { id: 'e', scheduledMs: null }, rows: [row(0, 359)], fixes: [], nowMs: 0 });
    expect(edge.stretch[0]).toBe(0);
  });

  it('is one dot at 5 min or less', () => {
    const r = run({ now: 330, rows: [row(320, 600)] });
    expect(r).toMatchObject({ source: 'arrival', kind: 'dashed', uncertaintyM: 249, rowAgeMs: 10000 });
  });

  it('draws no dot beyond 15 min', () => {
    expect(run({ now: 0, rows: [row(0, 1300)] })).toMatchObject({ source: 'none', kind: 'none', along: null, minutes: expect.closeTo(21.67, 1) });
    expect(run({ now: 0, rows: [row(0, 900)] }).along).toBeCloseTo(1030, 0); // 15 min exactly still draws
  });

  it('draws no dot while the bus has not left its first stop', () => {
    expect(run({ now: 0, rows: [row(0, 1170)] }).source).toBe('none'); // 19.5 min out on a 16 min route
  });

  it('keeps a GPS bus already shown when the countdown goes back over the first-stop limit, and takes no new one there (F4)', () => {
    // 16 min is the limit on this route: the bus has left its first stop when 16 min or less are left
    const shown = run({ now: 0, rows: [row(0, 950)], fixes: [fix(120, -20)] }); // 15.8 min out, a fix at 120 m
    expect(shown).toMatchObject({ source: 'gps', kind: 'disc' });
    const back = run({ now: 10, rows: [row(10, 1010)], fixes: [fix(120, -10)], prev: shown }); // the feed says 16.7 min again
    expect(back).toMatchObject({ source: 'gps', kind: 'disc', gpsRef: 120 });
    const fresh = run({ now: 10, rows: [row(10, 1010)], fixes: [fix(120, -10)] }); // the same, with no bus shown before
    expect(fresh.source).toBe('none');
    const another = run({ now: 10, rows: [row(10, 1010)], fixes: [fix(775, 10)], prev: shown }); // the only fix is another bus (655 m from the shown one, past its reach), still before the limit: not taken
    expect(another.source).toBe('none');
  });

  it('before the first-stop limit a shown GPS bus that drops out leaves no Arrival dot at the first stop either (F4)', () => {
    const near = { anchors: [[0, 0], [1000, 4]], boardAlong: 1000, stops: [{ along: 1000 }] }; // 4 min route
    const go = (now, rows, fixes, prev) => estimateBus({ route: near, departure: { id: 'd1', scheduledMs: null }, rows, fixes, nowMs: s(now), prev });
    const shown = go(0, [row(0, 230)], [fix(100, -20)], null); // 3.8 min out: GPS
    expect(shown.source).toBe('gps');
    const out = go(100, [row(100, 346)], [], shown); // 4.1 min out again, the fix is gone: still before the limit, nothing drawn
    expect(out.source).toBe('none');
  });

  it('ends 20 s after the row is due', () => {
    expect(run({ now: 620.5 })).toMatchObject({ source: 'none', ended: true });
    expect(run({ now: 620 }).ended).toBe(false);
  });
});

// Without GPS the bus is drawn nearer the stop than the timetable walk puts it: it drives at 3.3 m/s or 0.75 of the timetable speed, whichever is more.
describe('Arrival place without GPS', () => {
  it('puts the bus 3.3 m before the stop for each second left: 10 min left is 2020 m', () => {
    expect(run({ now: 0 }).along).toBeCloseTo(2020, 0);
    expect(run({ now: 0, rows: [row(0, 300)] }).along).toBeCloseTo(3010, 0);
    expect(run({ now: 0, rows: [row(0, 0)] }).along).toBeCloseTo(4000, 0);
  });

  it('uses 0.75 of the route\'s own timetable speed when that is more: a fast line', () => {
    const fast = { anchors: [[0, 0], [10000, 20]], boardAlong: 8000, stops: [{ along: 8000 }] }; // 8.33 m/s
    const r = estimateBus({ route: fast, departure: { id: 'f', scheduledMs: null }, rows: [row(0, 600)], fixes: [], nowMs: 0 });
    expect(r.along).toBeCloseTo(4250, 0);
  });
});

describe('Arrival place without GPS: edges and guards', () => {
  const on = (r, rows, now = 0, prev = null) => estimateBus({ route: r, departure: { id: 'x', scheduledMs: null }, rows, fixes: [], nowMs: s(now), prev });

  it('is the start of the route, not held, when the countdown is longer than the route', () => {
    const short = { anchors: [[0, 0], [1000, 12]], boardAlong: 1000, stops: [{ along: 1000 }] };
    expect(on(short, [row(0, 600)])).toMatchObject({ along: 0, held: false });
  });

  it('stays finite and on the route over a layover (two stops in one minute)', () => {
    const layover = { anchors: [[0, 0], [10, 6], [5000, 20]], boardAlong: 4000, stops: [{ along: 4000 }] };
    for (let left = 0; left <= 15 * 60; left += 15) {
      const { along } = on(layover, [row(0, left)]);
      expect(Number.isFinite(along)).toBe(true);
      expect(along).toBeGreaterThanOrEqual(0);
      expect(along).toBeLessThanOrEqual(4000);
    }
  });

  it('gives the Last arrival the same place as the Arrival at the same seconds left', () => {
    const last = run({ now: 100, rows: [row(0, 700)] }); // row 100 s old
    expect(last.source).toBe('last');
    expect(last.along).toBe(run({ now: 100, rows: [row(95, 700)] }).along);
  });

  it('counts down without going back or stepping over 60 m, across Arrival and Last arrival', () => {
    let prev = null;
    let was = null;
    for (let now = 0; now <= 600; now += 5) {
      prev = run({ now, rows: [row(0, 600)], prev });
      if (prev.along == null) continue;
      if (was != null) {
        expect(prev.along).toBeGreaterThanOrEqual(was);
        expect(prev.along - was).toBeLessThanOrEqual(60);
      }
      was = prev.along;
    }
  });

  it('still picks a fix within 800 m of the timetable walk, though over 800 m from the drawn place', () => {
    expect(run({ now: 0, fixes: [fix(750, 0)] }).source).toBe('gps'); // walk 1500 m, drawn 2020 m
  });

  it('still drops a fix within 800 m of the drawn place but over 800 m from the timetable walk', () => {
    expect(run({ now: 0, fixes: [fix(2400, 0)] }).source).toBe('arrival');
  });

  it('keeps the timetable place on the timetable walk', () => {
    expect(run({ now: 0, rows: [], scheduled: 600 }).along).toBeCloseTo(1500, 0);
  });

  it('still shows nothing before the first stop is left', () => {
    expect(run({ now: 0, rows: [row(0, 1170)] }).source).toBe('none');
  });
});

describe('Last arrival and Timetable', () => {
  it('keeps counting a row older than 90 s as the last arrival, up to 10 min', () => {
    expect(run({ now: 91 }).source).toBe('last');
    expect(run({ now: 91 })).toMatchObject({ kind: 'last', rowAgeMs: 91000 });
    expect(run({ now: 590 }).source).toBe('last');
  });

  it('falls to the timetable once the row is over 10 min old, and never moves the countdown', () => {
    const r = run({ now: 601, rows: [row(0, 700)] });
    expect(r).toMatchObject({ source: 'timetable', kind: 'hollow', uncertaintyM: 1100 });
    expect(r.minutes).toBeCloseTo(399 / 60, 3);
  });

  it('uses the timetable with no row', () => {
    const r = run({ now: 0, rows: [], scheduled: 600 });
    expect(r.source).toBe('timetable');
    expect(r.along).toBeCloseTo(1500, 0);
  });

  it('a timetable departure 20 s past due is over: nothing, and it stays over', () => {
    expect(run({ now: 619, rows: [], scheduled: 600 }).ended).toBe(false);
    const gone = run({ now: 621, rows: [], scheduled: 600 });
    expect(gone).toMatchObject({ source: 'none', ended: true, along: null });
    expect(run({ now: 700, rows: [], scheduled: 600, prev: gone }).ended).toBe(true);
  });

  it('has nothing with no row and no schedule', () => {
    expect(run({ now: 0, rows: [], scheduled: null })).toMatchObject({ source: 'none', along: null });
  });

  it('draws no timetable dot before the bus left, or beyond 15 min', () => {
    expect(run({ now: 0, rows: [], scheduled: 1200 }).along).toBeNull(); // 20 min out
    expect(run({ now: 0, rows: [], scheduled: 1100 }).along).toBeNull(); // 18.3 min: not left yet
  });
});

describe('GPS', () => {
  it('moves a fix on at the pace the countdown allows', () => {
    // 1700 m, 2300 m to go in the 600 s to the target: 3.83 m/s, 20 s on
    const r = run({ now: 20, fixes: [fix(1700, 0)] });
    expect(r).toMatchObject({ source: 'gps', kind: 'disc', uncertaintyM: 130, fixAgeMs: 20000, gpsRef: 1700 });
    expect(r.along).toBeCloseTo(1776.67, 1);
  });

  it('stops moving a fix on after 60 s but trusts it up to 90 s', () => {
    expect(run({ now: 80, fixes: [fix(1700, 0)], rows: [row(75, 600)] }).along).toBeCloseTo(1930, 0);
    expect(run({ now: 90, fixes: [fix(1700, 0)], rows: [row(85, 600)] }).source).toBe('gps');
    expect(run({ now: 91, fixes: [fix(1700, 0)], rows: [row(85, 600)] }).source).toBe('arrival');
  });

  it('never uses GPS without a live row of the departure', () => {
    expect(run({ now: 20, fixes: [fix(1700, 0)], rows: [], scheduled: 400 }).source).toBe('timetable');
  });

  it('needs a row at most 90 s old: an older one only counts the Last arrival', () => {
    expect(run({ now: 90, fixes: [fix(1700, 85)] }).source).toBe('gps');
    expect(run({ now: 91, fixes: [fix(2000, 90)] }).source).toBe('last');
    expect(run({ now: 200, fixes: [fix(2400, 190)] }).source).toBe('last');
    expect(run({ now: 601, fixes: [fix(2400, 590)], rows: [row(0, 700)] }).source).toBe('timetable');
  });

  it('drops a fix over 800 m from the arrival and uses the arrival', () => {
    expect(run({ now: 5, fixes: [fix(400, 0)] }).source).toBe('arrival'); // 1100 m from 1500
    expect(run({ now: 5, fixes: [fix(725, 5)] }).source).toBe('gps'); // 796 m from the search position at 1521 m
  });

  it('does not guess between two fitting buses', () => {
    expect(run({ now: 5, fixes: [fix(1300, 0), fix(1800, 0)] }).source).toBe('arrival');
  });

  it('uses a fix that is past the stop by at most 30 m', () => {
    expect(run({ now: 590, rows: [row(580, 600)], fixes: [fix(4020, 585)] }).source).toBe('gps');
    expect(run({ now: 590, rows: [row(580, 600)], fixes: [fix(4040, 585)] }).source).not.toBe('gps');
  });

  it('moves a slow bus at its own pace: 500 m to go in 240 s', () => {
    const r = run({ now: 60, fixes: [fix(3500, 0)], rows: [row(55, 240)] });
    expect(r.source).toBe('gps');
    expect(r.along).toBeCloseTo(3500 + (60 * 500) / 240, 1);
  });

  it('copes with a countdown that is already over at the fix', () => {
    const r = run({ now: 100, fixes: [fix(3800, 90)], rows: [row(95, 85)] });
    expect(r.source).toBe('gps');
    expect(r.along).toBeLessThanOrEqual(4000);
    expect(Number.isFinite(r.along)).toBe(true);
  });

  it('stops 15 m short with over 30 s left, unless the raw fix is there', () => {
    expect(run({ now: 40, fixes: [fix(3900, 0)], rows: [row(35, 160)] }).along).toBeLessThanOrEqual(3985);
    expect(run({ now: 40, fixes: [fix(3995, 35)], rows: [row(35, 140)] }).along).toBeCloseTo(3995, 0);
  });

  it('goes within 15 m of the stop with 30 s or less left', () => {
    const r = run({ now: 140, fixes: [fix(3950, 100)], rows: [row(135, 150)] }); // 1 m/s, 40 s on
    expect(r.along).toBeCloseTo(3990, 0);
  });
});

describe('never backwards, never past the stop', () => {
  it('holds the dot when a GPS pick is over 250 m behind it, and says so', () => {
    const prev = run({ now: 30, fixes: [fix(2400, 30)], rows: [row(25, 600)] }); // follows a bus at 2400, past the drawn place
    const r = run({ now: 40, fixes: [fix(1500, 35)], rows: [row(35, 600)], prev });
    expect(r.source).not.toBe('gps');
    expect(r.along).toBeGreaterThanOrEqual(2400);
    expect(r.held).toBe(true);
  });

  it('holds the dot against an arrival that is behind it', () => {
    const prev = run({ now: 30, fixes: [fix(2400, 30)], rows: [row(25, 600)] });
    const r = run({ now: 40, rows: [row(35, 600)], prev });
    expect(r.source).toBe('arrival');
    expect(r.along).toBeGreaterThanOrEqual(prev.along);
    expect(r.held).toBe(true);
    expect(r.stretch[0]).toBeCloseTo(1786, 0); // the full stretch every tick: only the motion keeps a tail from going back
  });

  it('survives a long run with GPS jumping back 300 m, gaps in the feed and a late row', () => {
    let prev = null;
    let highest = -1;
    for (let t = 0; t <= 640; t += 5) {
      const jump = t >= 100 && t < 160 ? 300 : 0;
      const fixes = t % 60 < 30 ? [fix(1500 + t * 4 - jump, t)] : [];
      prev = run({ now: t, fixes, prev, rows: [row(t - (t % 30), 600)] });
      if (prev.along == null) continue;
      expect(prev.along).toBeGreaterThanOrEqual(highest - 1e-9);
      expect(prev.along).toBeLessThanOrEqual(4000);
      highest = prev.along;
    }
  });

  it('never draws past the boarding stop', () => {
    const r = run({ now: 590, rows: [row(580, 600)], fixes: [fix(3990, 585)] });
    expect(r.along).toBeLessThanOrEqual(4000);
    expect(r.stretch === null || r.stretch[1] <= 4000).toBe(true);
  });

  it('keeps its memory through a result with no dot, so a recovery does not jump back', () => {
    const first = run({ now: 30, fixes: [fix(2400, 30)], rows: [row(25, 600)] });
    expect(first.source).toBe('gps');
    const blank = run({ now: 40, rows: [], scheduled: null, prev: first });
    expect(blank.along).toBeNull();
    expect(blank.maxAlong).toBe(first.maxAlong);
    const back = run({ now: 50, rows: [row(45, 600)], prev: blank });
    expect(back.along).toBeGreaterThanOrEqual(first.along);
    expect(back.held).toBe(true);
  });

  it('keeps the memory through 10 min offline: last known, timetable, then recovery', () => {
    const at = (now, over) => run({ now, rows: [row(0, 880)], scheduled: 880, ...over });
    let prev = at(0, { fixes: [fix(700, 0)] });
    expect(prev.source).toBe('gps');
    prev = at(300, { prev });
    expect(prev.source).toBe('last');
    prev = at(650, { prev });
    expect(prev.source).toBe('timetable');
    expect(prev.along).toBeCloseTo(3042, 0);
    const back = at(700, { rows: [row(690, 880)], fixes: [fix(3000, 695)], prev });
    expect(back.along).toBeGreaterThanOrEqual(prev.along);
    expect(back.held).toBe(true);
  });

  it('ignores the memory of another departure', () => {
    const other = { ...run({ now: 30, fixes: [fix(3000, 30)], rows: [row(25, 600)] }), depId: 'other' };
    const r = run({ now: 40, rows: [row(35, 600)], prev: other });
    expect(r.along).toBeCloseTo(2152, 0);
    expect(r.held).toBe(false);
  });
});

describe('the bus it follows', () => {
  const two = (a, b, t) => [fix(a, t), fix(b, t)];

  it('stays with its bus while it fits, where two would be ambiguous', () => {
    const first = run({ now: 10, fixes: [fix(1700, 5)], rows: [row(5, 600)] });
    expect(first.gpsRef).toBe(1700);
    const next = run({ now: 40, fixes: two(1800, 2450, 35), rows: [row(35, 600)], prev: first });
    expect(next).toMatchObject({ source: 'gps', gpsRef: 1800 });
  });

  it('remembers it through a gap in the feed of a minute', () => {
    const first = run({ now: 10, fixes: [fix(1700, 5)], rows: [row(5, 600)] });
    const gap = run({ now: 40, rows: [row(35, 600)], prev: first });
    expect(gap.source).toBe('arrival');
    expect(gap.gpsRef).toBe(1700);
    const next = run({ now: 70, fixes: two(1900, 2450, 65), rows: [row(65, 600)], prev: gap });
    expect(next).toMatchObject({ source: 'gps', gpsRef: 1900 });
  });

  it('forgets it after 2 min without a fix', () => {
    const first = run({ now: 10, fixes: [fix(1700, 5)], rows: [row(5, 600)] });
    const gap = run({ now: 140, rows: [row(135, 600)], prev: first });
    expect(gap.gpsRef).toBeNull();
  });
});
