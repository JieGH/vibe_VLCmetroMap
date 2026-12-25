#!/usr/bin/env node
// Capacitor runs this (npm script `capacitor:copy:before`) before it copies the web folder into an app (#359).
// The apps read only the current basemap parts, so the archive and the previous parts stay out of them.
// The web deploy (CI=true, no sync) keeps everything. public/ is never touched: the parts are cut from its archive.
const fs = require('node:fs');
const path = require('node:path');
const { filesFor, unwanted } = require('./split_basemap.cjs');

const dir = path.resolve(process.env.CAPACITOR_WEB_DIR || path.join(__dirname, '..', 'dist'), 'basemap');
const manifestFile = path.join(dir, 'valencia.pmtiles.json');
if (!fs.existsSync(manifestFile)) process.exit(0); // a clone that never fetched the basemap: the app uses online tiles

const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const files = m.version ? filesFor(m.size, m.chunkSize, (i) => `parts/valencia.${m.version}.p${i}`) : [];
const bad = files.filter((f) => { try { return fs.statSync(path.join(dir, f.name)).size !== f.size; } catch { return true; } });
if (!m.version || bad.length) {
  console.error(`[trim_app_basemap] ${dir}: the manifest names parts that are missing or have the wrong size (${bad.length ? bad[0].name : 'no version'}); nothing deleted`);
  process.exit(1);
}
const gone = [path.join(dir, 'valencia.pmtiles'), ...unwanted(dir, new Set(files.map((f) => path.join(dir, f.name))))];
gone.forEach((f) => fs.rmSync(f, { force: true }));
console.log(`[trim_app_basemap] removed the archive and ${gone.length - 1} old parts from ${dir}`);
