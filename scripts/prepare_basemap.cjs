#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const archive = path.join(root, 'public', 'basemap', 'valencia.pmtiles');

// 1. In CI / Cloudflare Workers Builds, fetch basemap if missing
if (process.env.WORKERS_CI) {
  // A failed fetch throws and stops the build: a site without its street map must not replace the live one.
  execFileSync('node', ['scripts/fetch_basemap.cjs'], { stdio: 'inherit', cwd: root });
}

// 2. If valencia.pmtiles exists, make sure the folder holds the parts that match it (content, not dates)
if (fs.existsSync(archive)) {
  const { split, isCurrent, sha256 } = require('./split_basemap.cjs');
  if (sha256(archive) !== require('./basemap_pin.json').sha256) {
    console.error('[prepare_basemap] public/basemap/valencia.pmtiles is not the archive scripts/basemap_pin.json names: run npm run fetch:basemap');
    process.exit(1);
  }
  if (isCurrent()) {
    console.log('[prepare_basemap] Basemap chunks are already up to date.');
  } else {
    console.log('[prepare_basemap] Splitting valencia.pmtiles into web-friendly chunks...');
    // Keep the archive in public/ (the parts are cut from it); the apps drop it and the old parts in trim_app_basemap.cjs
    split(false);
  }
}
