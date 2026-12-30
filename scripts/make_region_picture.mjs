#!/usr/bin/env node
// Makes the two Region Pictures (#511, ADR-0034) from our own map style and the pinned map data: npm run make:region-picture.
// Needs public/basemap/valencia.pmtiles (npm run fetch:basemap) and Playwright in the npx cache.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runnerImport } from 'vite';
import { playwright } from './lib/playwright.mjs';
import { regionPictureStamp, FLAVOURS } from './regionPictureCore.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pin = JSON.parse(fs.readFileSync(path.join(root, 'scripts/basemap_pin.json'), 'utf8'));
const archive = fs.readFileSync(path.join(root, 'public/basemap/valencia.pmtiles'));
if (crypto.createHash('sha256').update(archive).digest('hex') !== pin.sha256) throw new Error('public/basemap/valencia.pmtiles is not the pinned archive: run npm run fetch:basemap');
const { module: { buildVectorNoLabels } } = await runnerImport(path.join(root, 'src/utils/mapStyle.js'));

const WIDTH = 1536; const LIMIT = 150_000;
const [west, south, east, north] = pin.bbox.split(',').map(Number);
const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const height = Math.round((WIDTH * (mercator(north) - mercator(south))) / (((east - west) * Math.PI) / 180)); // so it lies on the tiles

const ORIGIN = 'http://region.picture';
const modules = (name) => path.join(root, 'node_modules', name);
const page_ = `<!doctype html><style>body{margin:0}#m{width:${WIDTH}px;height:${height}px}</style><div id="m"></div><script src="/pmtiles.js"></script>`;

const browser = await playwright().chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height } });
  await context.route(`${ORIGIN}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: 'text/html', body: page_ });
    if (name === 'valencia.pmtiles') {
      const [, from, to] = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range);
      const body = archive.subarray(Number(from), Number(to) + 1);
      return route.fulfill({ status: 206, headers: { 'content-range': `bytes ${from}-${Number(from) + body.length - 1}/${archive.length}` }, body });
    }
    const file = name === 'pmtiles.js' ? modules('pmtiles/dist/pmtiles.js') : modules(`maplibre-gl/dist/${path.basename(name)}`);
    return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(file) });
  });
  for (const [theme, flavour] of Object.entries(FLAVOURS)) {
    const page = await context.newPage();
    page.on('pageerror', (e) => { throw e; });
    await page.goto(ORIGIN);
    const url = await page.evaluate(async ({ layers, bounds }) => {
      const gl = await import('/maplibre-gl.mjs');
      gl.setWorkerUrl('/maplibre-gl-worker.mjs');
      gl.addProtocol('pmtiles', new window.pmtiles.Protocol().tile);
      const map = new gl.Map({
        container: 'm', bounds, attributionControl: false, fadeDuration: 0, pixelRatio: 1, canvasContextAttributes: { preserveDrawingBuffer: true },
        style: { version: 8, sources: { protomaps: { type: 'vector', url: `pmtiles://${location.origin}/valencia.pmtiles` } }, layers },
      });
      const errors = [];
      map.on('error', (e) => errors.push(e.error.message));
      await new Promise((ok) => map.once('idle', ok));
      if (errors.length) throw new Error(errors.join('; '));
      return map.getCanvas().toDataURL('image/webp', 0.7);
    }, { layers: buildVectorNoLabels(flavour), bounds: [[west, south], [east, north]] });
    const picture = Buffer.from(url.split(',')[1], 'base64');
    if (picture.length > LIMIT) throw new Error(`${theme}: ${picture.length} bytes, limit ${LIMIT}`);
    fs.writeFileSync(path.join(root, `src/assets/region-${theme}.webp`), picture);
    console.log(`region-${theme}.webp ${WIDTH}x${height} ${picture.length} bytes`);
    await page.close();
  }
  fs.writeFileSync(path.join(root, 'scripts/region_picture.json'), `${JSON.stringify(regionPictureStamp(pin, buildVectorNoLabels), null, 2)}\n`);
} finally {
  await browser.close();
}
