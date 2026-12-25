import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { firstVisitFiles, checkBundleSize } from './bundleSizeCore.mjs';

let dist;
const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true }); fs.writeFileSync(path.join(dist, f), text); };
const noise = (n) => crypto.randomBytes(n).toString('base64'); // does not compress

beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-size-'));
  put('index.html', `<script type="module" crossorigin src="/assets/index-A.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-B.js">
    <link rel="modulepreload" href="/vendor/maplibre/maplibre-gl-worker.mjs" />
    <link rel="preload" href="/basemap/valencia.pmtiles.json" as="fetch">
    <link rel="stylesheet" crossorigin href="/assets/index-C.css">`);
  put('assets/index-A.js', `import{a}from"./vendor-B.js";${noise(3000)}`);
  put('assets/vendor-B.js', noise(3000));
  put('assets/index-C.css', noise(1000));
  put('assets/MapView-D.js', `import{r}from"./runtime-E.js";import"./vendor-B.js";${noise(3000)}`);
  put('assets/runtime-E.js', noise(1000));
  put('assets/MapView-G.css', noise(500)); // the map chunk fetches its own stylesheet on a first visit
  put('assets/t-1999-F.js', noise(50000)); // lazy data: not part of a first visit
  put('vendor/maplibre/maplibre-gl-worker.mjs', noise(2000));
});
afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('firstVisitFiles', () => {
  it('lists the entry, its preloads, the stylesheet, the map chunk with its stylesheet and static imports and the worker, once each', () => {
    expect(firstVisitFiles(dist)).toEqual([
      'assets/MapView-D.js', 'assets/MapView-G.css', 'assets/index-A.js', 'assets/index-C.css', 'assets/runtime-E.js', 'assets/vendor-B.js', 'vendor/maplibre/maplibre-gl-worker.mjs',
    ]);
  });
});

describe('firstVisitFiles guards', () => {
  const keep = (f) => fs.readFileSync(path.join(dist, f));
  it('throws when the map chunk was renamed', () => {
    const js = keep('assets/MapView-D.js'); fs.renameSync(path.join(dist, 'assets/MapView-D.js'), path.join(dist, 'assets/Map-D.js'));
    try { expect(() => firstVisitFiles(dist)).toThrow(/MapView/); } finally { fs.renameSync(path.join(dist, 'assets/Map-D.js'), path.join(dist, 'assets/MapView-D.js')); }
    expect(keep('assets/MapView-D.js')).toEqual(js);
  });
  it('throws without the map stylesheet', () => {
    const css = keep('assets/MapView-G.css'); fs.rmSync(path.join(dist, 'assets/MapView-G.css'));
    try { expect(() => firstVisitFiles(dist)).toThrow(/stylesheet/); } finally { put('assets/MapView-G.css', css); }
  });
  it('throws on a second map chunk', () => {
    put('assets/MapView-X.js', noise(10));
    try { expect(() => firstVisitFiles(dist)).toThrow(/MapView/); } finally { fs.rmSync(path.join(dist, 'assets/MapView-X.js')); }
  });
  it('throws without the worker, and finds it in a version folder without a preload', () => {
    const html = keep('index.html').toString();
    put('index.html', html.replace(/.*maplibre-gl-worker.*\n/, '')); // no preload for it
    const w = path.join(dist, 'vendor/maplibre/maplibre-gl-worker.mjs');
    try {
      expect(firstVisitFiles(dist)).toContain('vendor/maplibre/maplibre-gl-worker.mjs');
      fs.mkdirSync(path.join(dist, 'vendor/maplibre/5.1.0'));
      fs.renameSync(w, path.join(dist, 'vendor/maplibre/5.1.0/maplibre-gl-worker.mjs'));
      expect(firstVisitFiles(dist)).toContain('vendor/maplibre/5.1.0/maplibre-gl-worker.mjs');
      fs.rmSync(path.join(dist, 'vendor/maplibre/5.1.0/maplibre-gl-worker.mjs'));
      expect(() => firstVisitFiles(dist)).toThrow(/worker/);
    } finally { put('index.html', html); fs.rmSync(path.join(dist, 'vendor/maplibre/5.1.0'), { recursive: true, force: true }); put('vendor/maplibre/maplibre-gl-worker.mjs', noise(2000)); }
  });
});

describe('checkBundleSize', () => {
  it('passes at the baseline and inside the margin', () => {
    const { total } = checkBundleSize(dist, { baselineBytes: 1, marginPct: 3 });
    expect(checkBundleSize(dist, { baselineBytes: total, marginPct: 3 }).ok).toBe(true);
    expect(checkBundleSize(dist, { baselineBytes: Math.ceil(total / 1.02), marginPct: 3 }).ok).toBe(true);
  });
  it('fails when the first visit grows more than the margin', () => {
    const { total } = checkBundleSize(dist, { baselineBytes: 1, marginPct: 3 });
    const r = checkBundleSize(dist, { baselineBytes: Math.floor(total / 1.05), marginPct: 3 });
    expect(r.ok).toBe(false);
    expect(r.limit).toBeLessThan(total);
  });
  it('fails on an artificially large bundle', () => {
    const { total } = checkBundleSize(dist, { baselineBytes: 1, marginPct: 3 });
    put('assets/MapView-D.js', `import{r}from"./runtime-E.js";${noise(60000)}`);
    expect(checkBundleSize(dist, { baselineBytes: total, marginPct: 3 }).ok).toBe(false);
  });
});
