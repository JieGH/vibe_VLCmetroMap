#!/usr/bin/env node
/**
 * Copies MapLibre GL's worker bundle from node_modules into public/vendor/maplibre/<hash>/, where <hash> comes from the
 * worker's bytes (scripts/maplibreWorker.cjs). This guarantees the worker protocol never desynchronizes from the
 * installed package version, and that a changed worker gets a new path. Older version folders are removed.
 */
const fs = require('fs');
const path = require('path');
const { SRC_WORKER, VENDOR_DIR, workerVersion } = require('./maplibreWorker.cjs');

function sync() {
  if (!fs.existsSync(SRC_WORKER)) {
    console.warn('[sync_maplibre_worker] Warning: node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs not found.');
    return;
  }

  const version = workerVersion();
  const destDir = path.join(VENDOR_DIR, version);
  const dest = path.join(destDir, 'maplibre-gl-worker.mjs');
  fs.mkdirSync(destDir, { recursive: true });

  // Pages opened before a deploy find the old worker gone; the old map code they run is gone with it (hashed chunks).
  for (const entry of fs.readdirSync(VENDOR_DIR)) {
    if (entry !== version) fs.rmSync(path.join(VENDOR_DIR, entry), { recursive: true, force: true });
  }

  if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(fs.readFileSync(SRC_WORKER))) {
    fs.copyFileSync(SRC_WORKER, dest);
    const sizeKb = (fs.statSync(dest).size / 1024).toFixed(1);
    console.log(`[sync_maplibre_worker] Synced maplibre-gl worker (${sizeKb} KB) to public/vendor/maplibre/${version}/`);
  } else {
    console.log('[sync_maplibre_worker] MapLibre worker bundle is already up to date.');
  }
}

sync();
