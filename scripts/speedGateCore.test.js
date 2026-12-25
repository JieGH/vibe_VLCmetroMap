import { describe, it, expect } from 'vitest';
import { measuresFrom, medianOf, judge, decidePush, isDoc } from './speedGateCore.mjs';

const limits = {
  usable: { label: 'Usable', unit: 'ms', marginPct: 5, limit: 1000 },
  tap: { label: 'Tap', unit: 'ms', marginAbs: 50, limit: 200 },
};

describe('judge', () => {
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

it('takes the median and ignores missing values', () => {
  expect(medianOf([3, null, 1, 2])).toBe(2);
  expect(medianOf([null])).toBeNull();
});

describe('decidePush', () => {
  const sha = (c) => c.repeat(40); const A = sha('a'); const B = sha('b'); const ZERO = '0'.repeat(40);
  const files = { 'a>b': ['README.md', 'docs/x.png'], 'b>a': ['src/App.jsx'] };
  const ctx = (passing) => ({ passing, changed: (x, y) => files[`${x[0]}>${y[0]}`] ?? null });
  const push = (ref, local, remote) => `${ref} ${local} refs/heads/main ${remote}\n`;
  it('refuses an app change to main without a passing result', () => {
    expect(decidePush(push('refs/heads/main', B, A), { passing: [], changed: () => ['src/a.js'] }).ok).toBe(false);
  });
  it('accepts it with a passing result for a commit that only documents followed', () => {
    expect(decidePush(push('refs/heads/main', B, A), ctx([A])).ok).toBe(true);
  });
  it('refuses when the code changed after the measured commit', () => {
    expect(decidePush(push('refs/heads/main', A, B), ctx([B])).ok).toBe(false);
  });
  it('needs no result when the push itself changes documents only', () => {
    expect(decidePush(push('refs/heads/main', B, A), ctx([])).ok).toBe(true);
  });
  it('lets other branches, deletions and unknown commits be handled', () => {
    expect(decidePush(`refs/heads/x ${B} refs/heads/x ${A}\n`, ctx([])).ok).toBe(true);
    expect(decidePush(`(delete) ${ZERO} refs/heads/main ${A}\n`, ctx([])).ok).toBe(true);
    expect(decidePush(push('refs/heads/main', B, ZERO), ctx([])).ok).toBe(false); // new main: nothing to diff against
    expect(decidePush(push('refs/heads/main', B, 'c'.repeat(40)), ctx([])).ok).toBe(false); // remote commit unknown here
  });
  it('treats .md and docs/ as documents', () => {
    expect(isDoc('docs/a/b.png')).toBe(true); expect(isDoc('CONTEXT.md')).toBe(true); expect(isDoc('src/a.js')).toBe(false);
  });
});
