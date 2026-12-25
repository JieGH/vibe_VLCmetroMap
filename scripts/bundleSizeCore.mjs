// Size guard for the first visit (#355): the gzip size of the code a first visit downloads, against a limit in
// scripts/speed_limits.json. The code that matters is the entry, its preloads, the stylesheets, the map chunk with
// its static imports and the map worker.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const STATIC_IMPORT = /(?:from|import)\s*"\.\/([^"]+\.m?js)"/g; // the minified form Vite writes

const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);

export function firstVisitFiles(dist) {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const found = new Set();
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="\/([^"]+)"[^>]*>/g)) {
    if (/<script/.test(m[0]) || /rel="(?:modulepreload|stylesheet)"/.test(m[0])) found.add(m[1]);
  }
  const assets = fs.readdirSync(path.join(dist, 'assets'));
  const maps = assets.filter((f) => /^MapView-.*\.js$/.test(f));
  if (maps.length !== 1) throw new Error(`Expected one assets/MapView-*.js chunk, found ${maps.length}: the guard would miss the map.`);
  if (!assets.some((f) => /^MapView-.*\.css$/.test(f))) throw new Error('No assets/MapView-*.css: the guard would miss the map stylesheet.');
  for (const f of assets.filter((f) => /^MapView-.*\.(?:js|css)$/.test(f))) found.add(`assets/${f}`); // the chunk downloads its stylesheet too
  // The worker is found in dist, not from the preloads, and may sit in a version folder.
  const workers = walk(path.join(dist, 'vendor')).filter((f) => /maplibre-gl-worker[^/]*\.m?js$/.test(f));
  if (!workers.length) throw new Error('No maplibre-gl-worker script under dist/vendor: the guard would miss the worker.');
  workers.forEach((f) => found.add(path.relative(dist, f).split(path.sep).join('/')));
  const add = (f) => { // the files a chunk imports sit beside it
    if (!/\.m?js$/.test(f)) return;
    for (const [, dep] of fs.readFileSync(path.join(dist, f), 'utf8').matchAll(STATIC_IMPORT)) {
      const rel = path.posix.join(path.posix.dirname(f), dep);
      if (!found.has(rel)) { found.add(rel); add(rel); }
    }
  };
  [...found].forEach(add);
  return [...found].sort();
}

export function checkBundleSize(dist, { baselineBytes, marginPct }) {
  const parts = Object.fromEntries(firstVisitFiles(dist).map((f) => [f, zlib.gzipSync(fs.readFileSync(path.join(dist, f)), { level: 9 }).length]));
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const limit = Math.floor(baselineBytes * (1 + marginPct / 100));
  return { ok: total <= limit, total, limit, parts };
}
