import { describe, it, expect, afterEach } from 'vitest';
import { parseHeaders, cacheControlFor, shiftDate, zoomSummary, DEFAULT_CACHE_CONTROL } from './benchCore.mjs';

const FILE = `# a comment
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/basemap/*
  X-Test: one
/*
  X-Test: two
`;

describe('cacheControlFor', () => {
  const rules = parseHeaders(FILE);
  it('reads a path rule and a wildcard rule from the file', () => {
    expect(cacheControlFor(rules, '/')).toBe('no-cache');
    expect(cacheControlFor(rules, '/assets/index-abc.js')).toBe('public, max-age=31536000, immutable');
  });
  it('falls back to the Cloudflare default for a path no rule matches', () => {
    expect(cacheControlFor(rules, '/basemap/valencia.pmtiles.p0')).toBe(DEFAULT_CACHE_CONTROL);
    expect(DEFAULT_CACHE_CONTROL).toBe('public, max-age=0, must-revalidate');
  });
  it('follows a changed line of the file', () => {
    const changed = parseHeaders(FILE + '/basemap/*\n  Cache-Control: public, max-age=60\n');
    expect(cacheControlFor(changed, '/basemap/valencia.pmtiles.p0')).toBe('public, max-age=60');
  });
  it('joins the values of one header set by several matching rules, as Cloudflare does', () => {
    const joined = parseHeaders('/assets/*\n  Cache-Control: public\n/*\n  Cache-Control: max-age=5\n');
    expect(cacheControlFor(joined, '/assets/a.js')).toBe('public, max-age=5');
  });
  it('matches a path rule exactly, so / does not match /index.html by prefix', () => {
    expect(cacheControlFor(parseHeaders('/\n  Cache-Control: no-store\n'), '/x')).toBe(DEFAULT_CACHE_CONTROL);
  });
});

describe('shiftDate', () => {
  const Real = Date;
  afterEach(() => { globalThis.Date = Real; });
  it('moves the clock of new dates and Date.now, and leaves dates given an argument alone', () => {
    shiftDate(-2 * 86400000);
    const diff = Real.now() - Date.now();
    expect(Math.abs(diff - 2 * 86400000)).toBeLessThan(50);
    expect(Math.abs(Real.now() - new Date().getTime() - 2 * 86400000)).toBeLessThan(50);
    expect(new Date(5).getTime()).toBe(5);
    expect(new Date('2026-12-25T10:00:00Z').getTime()).toBe(Real.UTC(2026, 11, 25, 10));
    expect(new Date() instanceof Real).toBe(true);
  });
  it('keeps running at real speed', async () => {
    shiftDate(1e9);
    const a = Date.now();
    await new Promise((ok) => setTimeout(ok, 120));
    expect(Date.now() - a).toBeGreaterThanOrEqual(100);
    expect(Date.now() - a).toBeLessThan(2000);
  });
});

describe('zoomSummary', () => {
  // The view is exactly tile 8/126/97 (Web Mercator); the two halves are its western children.
  const lng = (x, z) => (x / 2 ** z) * 360 - 180;
  const lat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
  const view = [lng(126, 8), lat(98, 8), lng(127, 8), lat(97, 8)];
  const whole = [[8, 126, 97]];
  const west = [[9, 252, 194], [9, 252, 195]];
  const frame = (dt, tiles, picture = null) => ({ dt, view, tiles, picture });

  it('counts nothing when a tile covers the screen, and the late frames', () => {
    expect(zoomSummary([frame(16, whole), frame(35, whole), frame(34, whole)])).toEqual({ emptyMs: 0, emptyPct: 0, roughMs: 0, late: 1, done: null });
  });
  it('counts the time with an Empty Map and its largest share', () => {
    expect(zoomSummary([frame(20, []), frame(30, west), frame(16, whole)])).toEqual({ emptyMs: 50, emptyPct: 100, roughMs: 0, late: 0, done: null });
  });
  it('is done when the tiles are there for good, not at the end of the watching', () => {
    const at = (t, ready) => ({ ...frame(10, whole), t, ready });
    expect(zoomSummary([at(10, false), at(20, true), at(30, false), at(40.4, true), at(50, true)]).done).toBe(40);
  });
  it('tells picture only from empty', () => {
    const eastHalf = [(view[0] + view[2]) / 2, view[1], view[2], view[3]];
    expect(zoomSummary([frame(20, [], view), frame(30, west, eastHalf), frame(10, [], eastHalf)])).toEqual({ emptyMs: 10, emptyPct: 50, roughMs: 60, late: 0, done: null });
  });
});
