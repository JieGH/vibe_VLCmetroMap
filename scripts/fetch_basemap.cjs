#!/usr/bin/env node
// Fetches the offline basemap: a PMTiles extract of the Valencia region plus
// the glyphs and sprites its style needs.
//
// The app is a Metrovalencia map and nothing else, so the basemap it needs is
// one region rather than a planet — small enough to ship with the app and read
// from disk with no network at all. On the web the same archive is read in parts
// (or by HTTP range request without a manifest), so a visitor downloads the few tiles they look at rather than
// the whole file.
//
// Like the GTFS Feed (ADR-0003), this is refetchable input rather than
// committed data: 40 MB of binary does not belong in git history. The app falls
// back to online raster tiles when it is absent, so a local clone that never ran
// this still shows a map — just one that stops resolving past zoom 16. A deploy
// never does that: a failed download here fails the build, so the old deploy stays live.
//
// The archive is pinned (scripts/basemap_pin.json): one fixed file with a checksum, downloaded from a GitHub
// Release of this repository, so two deploys can never carry different map data. A wrong checksum is an error.
//
//   npm run fetch:basemap                       the pinned archive
//   node scripts/fetch_basemap.cjs --new        a new build from Protomaps, with the values for the pin

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { cacheFile, sha256, CHUNK_SIZE } = require('./split_basemap.cjs');

const PIN = require('./basemap_pin.json');

// The region the app shows (#118) lives in one file, read here and by the camera limits in
// src/utils/mapRegion.js. The network's own box is lon -0.596..-0.325, lat 39.080..39.623, and the
// region pads it so panning off the end of a line does not run off the edge of the map.
// The basemap covers the Renfe Cercanias view (networkBbox: the drawn track plus 0.05 degrees, #212), which holds the Metro region.
const BBOX = require('../src/data/map_region.json').networkBbox.join(',');

// --new only. BASEMAP_MAXZOOM caps the archive's deepest zoom. Default 14 gives a 40 MB archive: 13 has no small streets or their names (#448), 15 is 84 MB. MapLibre
// overzooms vector tiles cleanly past it without needing heavy building-level tile data.
const MAXZOOM = Number(process.env.BASEMAP_MAXZOOM) || 14;
const MIN_BYTES = 2_000_000;

const PMTILES_VERSION = '1.31.2';
const ASSETS = 'https://protomaps.github.io/basemaps-assets';

// Latin plus the punctuation range. Valencian and Spanish place names live
// entirely in the first two; the third carries the dashes and quotes labels use.
const FONTSTACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
const RANGES = ['0-255', '256-511', '8192-8447'];

// One sprite per theme the app builds a style for — see SPRITE_SHEETS in src/utils/mapStyle.js.
const SPRITES = ['light', 'dark'];

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'public', 'basemap');
// Store in node_modules/.cache so CI (Netlify) persists the CLI and extracted
// basemap across builds instead of re-walking the 100 GB remote archive every push.
const cacheDir = path.join(root, 'node_modules', '.cache', 'metrovalencia-basemap');

const download = async (url, destination) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
      return fs.statSync(destination).size;
    } catch (err) {
      if (attempt >= 3) throw err;
    }
  }
};

// Downloads the pinned file into the cache and checks it. A file with another checksum is deleted and never used.
const fetchPinned = async (entry, cacheDir) => {
  const cached = cacheFile(entry.sha256, cacheDir);
  if (fs.existsSync(cached) && sha256(cached) === entry.sha256) return cached;
  const temporary = `${cached}.download`;
  await download(entry.url, temporary);
  const size = fs.statSync(temporary).size;
  if (size !== entry.bytes || sha256(temporary) !== entry.sha256) {
    fs.unlinkSync(temporary);
    throw new Error(`${entry.url} is not the pinned archive (${size} bytes, expected ${entry.bytes} with sha256 ${entry.sha256.slice(0, 12)}...)`);
  }
  fs.renameSync(temporary, cached);
  return cached;
};

// Protomaps publishes a build a day. Today's may not exist yet depending on the
// hour, so walk back until we find up to 3 recent candidate builds.
const findRecentBuilds = async (maxCandidates = 3) => {
  const candidates = [];
  for (let daysBack = 0; daysBack < 21 && candidates.length < maxCandidates; daysBack++) {
    const day = new Date(Date.now() - daysBack * 86400000);
    const stamp = day.toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://build.protomaps.com/${stamp}.pmtiles`;
    try {
      const response = await fetch(url, { method: 'HEAD' });
      if (response.ok) candidates.push(url);
    } catch {
      // ignore transient HEAD failure
    }
  }
  if (candidates.length === 0) {
    throw new Error('No Protomaps daily build found in the last 21 days');
  }
  return candidates;
};

// The extract is a range-request walk over a 100 GB remote archive, which is
// the Go tool's job rather than something worth reimplementing here.
const ensurePmtilesCli = async () => {
  const cached = path.join(cacheDir, 'pmtiles');
  if (fs.existsSync(cached)) return cached;

  const isDarwin = os.platform() === 'darwin';
  const platform = isDarwin ? 'Darwin' : 'Linux';
  const arch = os.arch() === 'arm64' ? 'arm64' : 'x86_64';
  // Darwin assets are hyphenated zips; Linux assets are underscored tarballs.
  const asset = isDarwin
    ? `go-pmtiles-${PMTILES_VERSION}_${platform}_${arch}.zip`
    : `go-pmtiles_${PMTILES_VERSION}_${platform}_${arch}.tar.gz`;
  const url = `https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/${asset}`;

  console.log(`  fetching the pmtiles CLI (${platform}/${arch})`);
  const archive = path.join(cacheDir, asset);
  await download(url, archive);
  if (isDarwin) {
    execFileSync('unzip', ['-o', '-q', archive, 'pmtiles', '-d', cacheDir]);
  } else {
    execFileSync('tar', ['-xzf', archive, '-C', cacheDir, 'pmtiles']);
  }
  fs.chmodSync(cached, 0o755);
  fs.unlinkSync(archive);
  return cached;
};

const releaseUrl = (hash) => `https://github.com/JieGH/vibe_VLCmetroMap/releases/download/basemap-${hash.slice(0, 12)}/valencia.pmtiles`;

// The complete new content of basemap_pin.json. Today's archive becomes `previous` in the versioned layout, because
// pages opened before the deploy hold its parts' names; without it the next change breaks them. Run --new before
// changing CHUNK_SIZE, because `previous` must carry the part size that is live.
const pinFor = (built, current) => ({
  note: current.note,
  sha256: built.sha256,
  bytes: built.bytes,
  bbox: built.bbox,
  maxzoom: built.maxzoom,
  url: releaseUrl(built.sha256),
  previous: { sha256: current.sha256, bytes: current.bytes, url: current.url, layout: 'versioned', chunkSize: CHUNK_SIZE },
});

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

// A new build from Protomaps, for a deliberate change of the pin. It touches neither public/basemap nor the pin.
const extractNew = async () => {
  fs.mkdirSync(cacheDir, { recursive: true });
  const target = path.join(cacheDir, 'valencia-new.pmtiles');
  const cli = await ensurePmtilesCli();
  let lastError = null;
  for (const build of await findRecentBuilds(3)) {
    try {
      console.log(`Extracting ${BBOX} from ${build}`);
      execFileSync(cli, ['extract', build, target, `--bbox=${BBOX}`, ...(MAXZOOM ? [`--maxzoom=${MAXZOOM}`] : [])], { stdio: 'inherit' });
      if (fs.existsSync(target) && fs.statSync(target).size > MIN_BYTES) {
        const hash = sha256(target);
        const final = cacheFile(hash);
        fs.renameSync(target, final);
        console.log(`\nUpload ${path.relative(root, final)} as valencia.pmtiles to a GitHub Release tagged basemap-${hash.slice(0, 12)} (--latest=false), then make this the whole of scripts/basemap_pin.json:`);
        console.log(JSON.stringify(pinFor({ sha256: hash, bytes: fs.statSync(final).size, bbox: BBOX, maxzoom: MAXZOOM }, PIN), null, 2));
        return;
      }
    } catch (err) {
      lastError = err;
      try { fs.unlinkSync(target); } catch { /* ignore */ }
    }
  }
  throw lastError || new Error('pmtiles extract failed');
};

const main = async () => {
  if (process.argv.includes('--new')) return extractNew();
  fs.mkdirSync(outDir, { recursive: true });

  const archive = path.join(outDir, 'valencia.pmtiles');
  if (fs.existsSync(archive) && sha256(archive) === PIN.sha256) {
    const cached = cacheFile(PIN.sha256); // the speed gate and the next release's `previous` read the cache, and npm ci empties it
    if (!fs.existsSync(cached) || sha256(cached) !== PIN.sha256) { fs.mkdirSync(cacheDir, { recursive: true }); fs.copyFileSync(archive, cached); }
    console.log(`  reusing existing ${path.relative(root, archive)} — ${mb(fs.statSync(archive).size)}`);
  } else {
    fs.copyFileSync(await fetchPinned(PIN, cacheDir), archive);
    console.log(`  ${path.relative(root, archive)} — ${mb(fs.statSync(archive).size)}, sha256 ${PIN.sha256.slice(0, 12)}`);
  }
  // The parts for pages opened before the deploy are cut from the archive they know.
  if (PIN.previous && PIN.previous.sha256 !== PIN.sha256) await fetchPinned(PIN.previous, cacheDir);

  let glyphBytes = 0;
  for (const fontstack of FONTSTACKS) {
    for (const range of RANGES) {
      const dest = path.join(outDir, 'fonts', fontstack, `${range}.pbf`);
      if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
        glyphBytes += fs.statSync(dest).size;
      } else {
        glyphBytes += await download(
          `${ASSETS}/fonts/${encodeURIComponent(fontstack)}/${range}.pbf`,
          dest
        );
      }
    }
  }
  console.log(`  fonts — ${mb(glyphBytes)} across ${FONTSTACKS.length * RANGES.length} files`);

  let spriteBytes = 0;
  // MapLibre asks for `<name>@2x` on dense screens and does not fall back to the 1x sheet; a host that answers
  // the missing file with its HTML fallback then breaks icon loading ("train_station could not be loaded").
  for (const sprite of SPRITES.flatMap((name) => [name, `${name}@2x`])) {
    for (const extension of ['json', 'png']) {
      const dest = path.join(outDir, 'sprites', `${sprite}.${extension}`);
      if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
        spriteBytes += fs.statSync(dest).size;
      } else {
        spriteBytes += await download(
          `${ASSETS}/sprites/v4/${sprite}.${extension}`,
          dest
        );
      }
    }
  }
  console.log(`  sprites — ${mb(spriteBytes)}`);
  // Workers static assets do not honour Range on a cache hit, so ship the archive as plain parts instead.
  if (process.env.WORKERS_CI) require('./split_basemap.cjs').split(true);
  console.log('Done. `npm run build` then `npx cap sync ios` puts it in the app.');
};

module.exports = { fetchPinned, pinFor, SPRITES };

if (require.main === module) {
  main().catch((error) => {
    console.error(`fetch:basemap failed — ${error.message}`);
    process.exit(1);
  });
}
