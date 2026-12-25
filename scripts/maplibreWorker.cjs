// Where the map worker lives. The path carries a hash of the worker's bytes, so a page never pairs new map code with
// an old worker out of a long cache (/vendor/* is cached for a year). vite.config.js, the sync script and the tests all
// read the path from here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC_WORKER = path.resolve(__dirname, '../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
const VENDOR_DIR = path.resolve(__dirname, '../public/vendor/maplibre');

/** The folder name for these worker bytes: 10 hex characters of their sha256. */
const workerVersion = (file = SRC_WORKER) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);

/** The URL the app and index.html load the worker from. */
const workerUrl = (file) => `/vendor/maplibre/${workerVersion(file)}/maplibre-gl-worker.mjs`;

module.exports = { SRC_WORKER, VENDOR_DIR, workerVersion, workerUrl };
