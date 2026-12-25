// Where the map worker lives: /vendor/maplibre/<hash>/maplibre-gl-worker.mjs, a hash of the worker's bytes, so new map
// code never pairs with an old worker. The path is cached for one day (public/_headers), not longer: a missing worker is
// answered with HTML and would stay broken. The old flat path (v1.29) stays one release for pages still open. vite.config.js,
// the sync script and the tests all read the path from here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC_WORKER = path.resolve(__dirname, '../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
const VENDOR_DIR = path.resolve(__dirname, '../public/vendor/maplibre');

/** The folder name for these worker bytes: 10 hex characters of their sha256. */
const workerVersion = (file = SRC_WORKER) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);

/** The URL the map code loads the worker from. */
const workerUrl = (file) => `/vendor/maplibre/${workerVersion(file)}/maplibre-gl-worker.mjs`;

module.exports = { SRC_WORKER, VENDOR_DIR, workerVersion, workerUrl };
