import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parseHeaders, cacheControlFor } from './benchCore.mjs';

const rules = parseHeaders(fs.readFileSync('public/_headers', 'utf8'));
const netlify = fs.readFileSync('netlify.toml', 'utf8');
const YEAR = 'public, max-age=31536000, immutable';
const DAY = 'public, max-age=86400';

// Cloudflare reads public/_headers and Netlify reads netlify.toml; the two must say the same.
describe('cache headers (#357)', () => {
  it.each([
    ['/basemap/parts/valencia.abc-64k.p7', YEAR],
    ['/vendor/maplibre/0bf06492bd/maplibre-gl-worker.mjs', DAY],
    ['/vendor/maplibre/maplibre-gl-worker.mjs', DAY],
    ['/fonts/Overpass-subset.woff2', 'public, max-age=604800'],
    ['/basemap/valencia.pmtiles.json', 'public, max-age=0, must-revalidate'],
    ['/basemap/valencia.pmtiles.p3', 'public, max-age=0, must-revalidate'],
  ])('%s', (url, expected) => {
    expect(cacheControlFor(rules, url)).toBe(expected);
  });

  it('netlify.toml has the same rule for each path pattern', () => {
    for (const [pattern, value] of [['/basemap/parts/*', YEAR], ['/vendor/maplibre/*', DAY], ['/fonts/*', 'public, max-age=604800']]) {
      expect(netlify).toContain(`for = "${pattern}"\n  [headers.values]\n    Cache-Control = "${value}"`);
    }
  });
});
