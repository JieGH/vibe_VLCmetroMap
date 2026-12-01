// Accuracy of the bus without GPS against the recordings of docs/research/bus-calibration (measured 2026-12-01): the real estimateBus
// with fixes: [] at every 5 s of every pass, compared with the true place at each GPS fix time.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { estimateBus } from './busPosition';

const load = (name) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/research/bus-calibration', name), 'utf8')).passes;
const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const share = (v, pred) => v.filter(pred).length / v.length;

const errors = (passes) => passes.flatMap(({ line, anchors, board, stops, rows, passT, fixes }) => {
  const route = { anchors, boardAlong: board, stops: stops.map((along) => ({ along })) };
  const fixAt = new Map(fixes.map((f) => [f[0], f]));
  const times = [...new Set([...Array.from({ length: Math.floor((passT - rows[0][0]) / 5) + 1 }, (_, i) => rows[0][0] + i * 5), ...fixAt.keys()])]
    .filter((t) => t >= rows[0][0] && t <= passT).sort((a, b) => a - b);
  let prev = null;
  const out = [];
  for (const t of times) {
    const seen = rows.filter((r) => r[0] <= t).map(([seenS, targetS]) => ({ seenMs: seenS * 1000, targetMs: targetS * 1000 }));
    prev = estimateBus({ route, departure: { id: 'p', scheduledMs: null }, rows: seen, fixes: [], nowMs: t * 1000, prev });
    const fix = fixAt.get(t);
    if (fix && prev.along != null) out.push({ line, error: prev.along - fix[1], leftS: fix[2] });
  }
  return out;
});

const near = (e) => e.filter((x) => x.leftS <= 300);
const within300 = (e) => share(near(e), (x) => Math.abs(x.error) <= 300);

describe('held-out recording (not used to fit)', () => {
  const e = errors(load('replay-held-out.json'));
  it('is within 300 m for 80% of the fixes with 300 s or less left', () => expect(within300(e)).toBeGreaterThanOrEqual(0.8));
  it('has a median error of 200 m or less', () => expect(median(e.map((x) => Math.abs(x.error)))).toBeLessThanOrEqual(200));
  it('is not biased: the median error is within 75 m', () => expect(Math.abs(median(e.map((x) => x.error)))).toBeLessThanOrEqual(75));
  it('is over 300 m ahead of the bus at most 12% of the time', () => expect(share(e, (x) => x.error > 300)).toBeLessThanOrEqual(0.12));
});

describe('evening recording (used to fit: regression only)', () => {
  const e = errors(load('replay-evening.json'));
  it('is within 300 m for 85% of the fixes with 300 s or less left', () => expect(within300(e)).toBeGreaterThanOrEqual(0.85));
  it('has a median error of 190 m or less', () => expect(median(e.map((x) => Math.abs(x.error)))).toBeLessThanOrEqual(190));
  it('is not biased: the median error is within 110 m', () => expect(Math.abs(median(e.map((x) => x.error)))).toBeLessThanOrEqual(110));
  it('is over 300 m ahead of the bus at most 6% of the time', () => expect(share(e, (x) => x.error > 300)).toBeLessThanOrEqual(0.06));
  it.each([[0, 2, 130], [2, 5, 239], [5, 10, 546], [10, 15, 861]])('beats the old median in the %i-%i min band (%i m)', (lo, hi, was) => {
    const band = e.filter((x) => x.leftS > lo * 60 && x.leftS <= hi * 60);
    expect(median(band.map((x) => Math.abs(x.error)))).toBeLessThan(was);
  });
  it('line 23 has a median error of 500 m or less (600 before)', () => expect(median(e.filter((x) => x.line === '23').map((x) => Math.abs(x.error)))).toBeLessThanOrEqual(500));
});
