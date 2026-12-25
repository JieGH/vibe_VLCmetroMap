#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const archive = path.join(root, 'public', 'basemap', 'valencia.pmtiles');

// 1. In CI / Cloudflare Workers Builds, fetch basemap if missing
if (process.env.WORKERS_CI) {
  try {
    execFileSync('node', ['scripts/fetch_basemap.cjs'], { stdio: 'inherit', cwd: root });
  } catch (err) {
    console.warn('[prepare_basemap] fetch_basemap failed in CI:', err.message);
  }
}

// 2. If valencia.pmtiles exists, make sure the folder holds the parts that match it (content, not dates)
if (fs.existsSync(archive)) {
  const { split, isCurrent } = require('./split_basemap.cjs');
  if (isCurrent()) {
    console.log('[prepare_basemap] Basemap chunks are already up to date.');
  } else {
    console.log('[prepare_basemap] Splitting valencia.pmtiles into web-friendly chunks...');
    // Keep archive for iOS bundle, create chunks for web deploy
    split(false);
  }
}
