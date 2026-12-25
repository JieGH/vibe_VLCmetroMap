import { describe, it, expect } from 'vitest';
import { measuresFrom, median, measureOf, mergeRetry, judge, table, decidePush, isDoc } from './speedGateCore.mjs';

const limits = {
  usable: { label: 'Usable', unit: 'ms', marginPct: 5, limit: 1000 },
  tap: { label: 'Tap', unit: 'ms', marginAbs: 50, limit: 200 },
};

describe('judge', () => {
  const acc = (o = {}) => ({ usable: { ...limits.usable, accepted: { against: 'abc1234', limit: 1100, ...o } } });
  it('lets an accepted loss pass the last-version comparison while the live version is the one it names', () => {
    const r = judge({ usable: 900 }, { usable: 1050 }, acc(), 'abc1234def');
    expect(r.pass).toBe(false); // the fixed limit (1000) still has to hold
    expect(judge({ usable: 900 }, { usable: 990 }, { usable: { ...limits.usable, marginPct: 1, accepted: { against: 'abc1234', limit: 1000 } } }, 'abc1234def').pass).toBe(true);
  });
  it('marks an accepted loss in the table, which goes into the release page', () => {
    const l = { usable: { ...limits.usable, marginPct: 1, accepted: { against: 'abc1234', limit: 1000 } } };
    expect(table(judge({ usable: 900 }, { usable: 990 }, l, 'abc1234def'))).toContain('pass (accepted loss)');
    expect(table(judge({ usable: 900 }, { usable: 900 }, l, 'abc1234def'))).not.toContain('accepted');
  });
  it('lets the accepted limit stand in for the margin only, never for the fixed limit', () => {
    const l = { usable: { ...limits.usable, marginPct: 1, limit: 1200, accepted: { against: 'abc1234', limit: 1100 } } };
    expect(judge({ usable: 900 }, { usable: 1100 }, l, 'abc1234def').pass).toBe(true);
    expect(judge({ usable: 900 }, { usable: 1101 }, l, 'abc1234def').pass).toBe(false);
  });
  it('expires when the live version changes, and ignores a short sha', () => {
    const l = { usable: { ...limits.usable, marginPct: 1, limit: 1200, accepted: { against: 'abc1234', limit: 1100 } } };
    expect(judge({ usable: 900 }, { usable: 1100 }, l, 'fff1234def').pass).toBe(false);
    expect(judge({ usable: 900 }, { usable: 1100 }, { usable: { ...l.usable, accepted: { against: 'abc12', limit: 1100 } } }, 'abc12def').pass).toBe(false);
    expect(judge({ usable: 900 }, { usable: 1100 }, l).pass).toBe(false);
  });
  it('passes a version that is within both the margin of the last one and the fixed limit', () => {
    expect(judge({ usable: 900, tap: 150 }, { usable: 940, tap: 190 }, limits).pass).toBe(true);
  });
  it('fails only the line that lost, and says which comparison', () => {
    const r = judge({ usable: 900, tap: 100 }, { usable: 940, tap: 160 }, limits);
    expect(r.pass).toBe(false);
    expect(r.lines.map((l) => l.ok)).toEqual([true, false]);
    expect(r.lines[1]).toMatchObject({ vsLast: false, vsFixed: true });
  });
  it('lets several small losses that each pass the last version fail the fixed limit', () => {
    let v = 900; let last;
    for (let i = 0; i < 10; i++) { const next = v * 1.04; last = judge({ usable: v }, { usable: next }, { usable: limits.usable }); if (next <= 1000) expect(last.pass).toBe(true); else { expect(last.lines[0]).toMatchObject({ vsLast: true, vsFixed: false }); expect(last.pass).toBe(false); break; } v = next; }
    expect(last.pass).toBe(false);
  });
  it('fails a missing value on either side, never passes it', () => {
    expect(judge({ usable: 900, tap: 100 }, { usable: null, tap: 100 }, limits).lines[0].ok).toBe(false);
    expect(judge({ usable: null, tap: 100 }, { usable: 900, tap: 100 }, limits).lines[0].ok).toBe(false);
    expect(judge({ tap: 100 }, { tap: 100 }, limits).pass).toBe(false);
  });
});

describe('measuresFrom', () => {
  it('reads Map Usable as the later of splash and stations, and Map Complete', () => {
    const out = { rows: [{ net: 'slow4g', visit: 'cold', splashGone: 8000, stations: 8100, mapSettled: 15000 }, { net: 'slow4g', visit: 'warm', splashGone: 900, stations: 700, mapSettled: 1400 }] };
    expect(measuresFrom('load', out)).toEqual({ usableCold: 8100, completeCold: 15000, usableWarm: 900 });
  });
  it('takes the operator time off Tap to Arrivals', () => {
    const out = { apiMs: 400, rows: [{ task: 'metroStation', done: 560 }, { task: 'renfeNord', done: 4300 }] };
    expect(measuresFrom('tasks', out)).toMatchObject({ tapToArrivals: 160, nordBoard: 4300, route: null });
  });
  it('reads drag and load of the baseline, and growth as the slope from cycle 10 to 60', () => {
    expect(measuresFrom('render', { rows: [{ variant: 'baseline', panLate: 3, selBusyPct: 40 }] })).toEqual({ dragLate: 3, openLoad: 40 });
    expect(measuresFrom('session', { rows: [{ cycle: 10, nodes: 1000 }, { cycle: 60, nodes: 1100 }] })).toEqual({ growth: 2 });
    expect(measuresFrom('session', { rows: [{ cycle: 10, nodes: 1000 }] })).toEqual({ growth: null });
  });
  it('gives null for a missing run instead of zero', () => {
    expect(measuresFrom('load', null)).toEqual({ usableCold: null, completeCold: null, usableWarm: null });
  });
});

it('takes the median, the mean of the two middle values for an even count, and ignores missing values', () => {
  expect(median([3, null, 1, 2])).toBe(2);
  expect(median([1, 5])).toBe(3);
  expect(median([1, 2, 10, 20])).toBe(6);
  expect(median([null])).toBeNull();
});

describe('measureOf', () => {
  it('needs a valid value from a majority of the runs', () => {
    expect(measureOf([100, 300, null])).toBe(200);
    expect(measureOf([100, null, null])).toBeNull();
    expect(measureOf([100, null])).toBeNull();
    expect(measureOf([100, 200])).toBe(150);
  });
});

describe('mergeRetry', () => {
  it('replaces only the measures that failed the first time', () => {
    const first = { old: { a: 1, b: 2 }, new: { a: 10, b: 20 } };
    const retry = { old: { a: 5, b: 6 }, new: { a: 50, b: 60 } };
    expect(mergeRetry(first, retry, ['b'])).toEqual({ old: { a: 1, b: 6 }, new: { a: 10, b: 60 } });
    expect(first.old.b).toBe(2);
  });
});

it('does not pass when there is no measure', () => {
  expect(judge({}, {}, {}).pass).toBe(false);
});

describe('decidePush', () => {
  const sha = (c) => c.repeat(40); const A = sha('a'); const B = sha('b'); const C = sha('c'); const ZERO = '0'.repeat(40);
  const files = { 'a>b': ['README.md', 'docs/x.png'], 'b>a': ['src/App.jsx'], 'a>c': ['docs/y.md'], 'c>a': ['docs/y.md'], 'b>c': ['src/c.js'], 'c>b': ['src/c.js'] };
  const ctx = (passing) => ({ passing, changed: (x, y) => (x === y ? [] : files[`${x[0]}>${y[0]}`] ?? null) });
  const push = (local, remote) => `refs/heads/main ${local} refs/heads/main ${remote}\n`;
  const res = (commit, against) => ({ commit, against });
  it('refuses an app change to main without a passing result', () => {
    expect(decidePush(push(B, A), { passing: [], changed: () => ['src/a.js'] }).ok).toBe(false);
  });
  it('accepts a result for a commit that only documents followed, measured against the live commit', () => {
    expect(decidePush(push(C, A), { passing: [res(B, A)], changed: (x, y) => (x[0] === 'b' && y[0] === 'c' ? ['docs/z.md'] : ['src/q.js']) }).ok).toBe(true);
  });
  it('accepts a result measured against a commit that differs from the live one by documents only', () => {
    expect(decidePush(push(B, C), { passing: [res(B, A)], changed: (x, y) => (x === y ? [] : x[0] === 'a' && y[0] === 'c' ? ['docs/y.md'] : ['src/q.js']) }).ok).toBe(true);
  });
  it('refuses a result measured against some other commit than the live one', () => {
    expect(decidePush(push(B, A), { passing: [res(B, C)], changed: (x, y) => (x === y ? [] : ['src/q.js']) }).ok).toBe(false);
  });
  it('refuses a result against itself', () => {
    expect(decidePush(push(B, A), { passing: [res(B, B)], changed: (x, y) => (x === y ? [] : ['src/q.js']) }).ok).toBe(false);
  });
  it('refuses when the code changed after the measured commit', () => {
    expect(decidePush(push(A, B), ctx([res(B, B)])).ok).toBe(false);
  });
  it('needs no result when the push itself changes documents only', () => {
    expect(decidePush(push(B, A), ctx([])).ok).toBe(true);
  });
  it('lets other branches, deletions and unknown commits be handled', () => {
    expect(decidePush(`refs/heads/x ${B} refs/heads/x ${A}\n`, ctx([])).ok).toBe(true);
    expect(decidePush(`(delete) ${ZERO} refs/heads/main ${A}\n`, ctx([])).ok).toBe(true);
    expect(decidePush(push(B, ZERO), ctx([])).ok).toBe(false); // new main: nothing to diff against
    expect(decidePush(push(B, 'd'.repeat(40)), ctx([])).ok).toBe(false); // remote commit unknown here
  });
  it('treats .md and docs/ as documents', () => {
    expect(isDoc('docs/a/b.png')).toBe(true); expect(isDoc('CONTEXT.md')).toBe(true); expect(isDoc('src/a.js')).toBe(false);
  });
});
