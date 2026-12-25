#!/usr/bin/env node
// Cuts public/basemap/valencia.pmtiles into fixed-size parts and writes valencia.pmtiles.json describing them.
// Hosts that cannot answer HTTP Range requests (Cloudflare Workers static assets) read the basemap through
// src/utils/chunkedSource.js instead. fetch_basemap.cjs runs this on Workers Builds; prepare_basemap.cjs runs it
// whenever the parts do not match the archive.
//
// Two sets of parts sit in the folder:
//  - the current set: 64 KiB parts in basemap/parts/, named valencia.<archive hash>-<part size>.p<N>, so another
//    archive or part size can never reuse a name that a browser holds for a year;
//  - the previous set (basemap_pin.json `previous`): what pages opened before the deploy still ask for. Those
//    pages know the old manifest, so they need the old names, cut from the archive that page knew.
//
// With --only-parts (what Workers Builds uses) the whole archive is deleted afterwards, so the deploy carries
// the data once.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CHUNK_SIZE = 64 * 1024;
const root = path.resolve(__dirname, '..');
const defaults = {
  dir: path.join(root, 'public', 'basemap'),
  pin: require('./basemap_pin.json'),
  chunkSize: CHUNK_SIZE,
  cacheDir: path.join(root, 'node_modules', '.cache', 'metrovalencia-basemap'),
};

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const cacheFile = (hash, cacheDir = defaults.cacheDir) => path.join(cacheDir, `valencia-${hash.slice(0, 12)}.pmtiles`);
const version = (hash, chunkSize) => `${hash.slice(0, 12)}-${chunkSize / 1024}k`;
// Where each layout keeps its parts, relative to the basemap folder.
const partName = {
  legacy: (_hash, _chunk, i) => `valencia.pmtiles.p${i}`,
  versioned: (hash, chunk, i) => `parts/valencia.${version(hash, chunk)}.p${i}`,
};

// The files of one set, with the size each must have.
const filesFor = (bytes, chunk, name) => {
  const parts = Math.ceil(bytes / chunk);
  return Array.from({ length: parts }, (_, i) => ({ name: name(i), size: i === parts - 1 ? bytes - chunk * (parts - 1) : chunk }));
};

// Every set of parts the folder must hold: the current one first, then the previous one.
function sets(hash, bytes, o) {
  const prev = o.pin.previous;
  return [
    { layout: 'versioned', hash, bytes, chunk: o.chunkSize },
    ...(prev ? [{ layout: prev.layout, hash: prev.sha256, bytes: prev.bytes, chunk: prev.chunkSize }] : []),
  ].map((s) => {
    const files = filesFor(s.bytes, s.chunk, (i) => partName[s.layout](s.hash, s.chunk, i));
    return { ...s, parts: files.length, files };
  });
}

// No page reads `previous`: it is there so isCurrent() notices when the pin names another previous set.
const manifestFor = (all, bytes) => ({
  size: bytes,
  chunkSize: all[0].chunk,
  parts: all[0].parts,
  version: version(all[0].hash, all[0].chunk),
  ...(all[1] ? { previous: version(all[1].hash, all[1].chunk) } : {}),
});

// Part files of either name style that the plan does not name.
function stale(dir, all) {
  return unwanted(dir, new Set(all.flatMap((s) => s.files.map((f) => path.join(dir, f.name)))));
}

function unwanted(dir, wanted) {
  return [[dir, /^valencia\.pmtiles\.p\d+$/], [path.join(dir, 'parts'), /^valencia\..+\.p\d+$/]]
    .flatMap(([d, re]) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => re.test(f)).map((f) => path.join(d, f)) : []))
    .filter((f) => !wanted.has(f));
}

const planFor = (archive, o) => {
  const bytes = fs.statSync(archive).size;
  return { bytes, all: sets(sha256(archive), bytes, o) };
};

/** True when the folder already holds exactly the parts and manifest the archive and the pin call for. */
function isCurrent(options = {}) {
  const o = { ...defaults, ...options };
  const archive = path.join(o.dir, 'valencia.pmtiles');
  if (!fs.existsSync(archive)) return true; // nothing to split (Workers Builds removes the archive after splitting)
  const { bytes, all } = planFor(archive, o);
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(o.dir, 'valencia.pmtiles.json'), 'utf8'));
    if (JSON.stringify(manifest) !== JSON.stringify(manifestFor(all, bytes))) return false;
  } catch { return false; }
  const present = all.every((s) => s.files.every((f) => {
    try { return fs.statSync(path.join(o.dir, f.name)).size === f.size; } catch { return false; }
  }));
  return present && stale(o.dir, all).length === 0;
}

const cut = (source, dir, set) => {
  if (fs.statSync(source).size !== set.bytes) throw new Error(`${source} is not ${set.bytes} bytes`);
  const fd = fs.openSync(source, 'r');
  const buffer = Buffer.alloc(set.chunk);
  set.files.forEach((f, i) => {
    const read = fs.readSync(fd, buffer, 0, set.chunk, i * set.chunk);
    fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true });
    fs.writeFileSync(path.join(dir, f.name), buffer.subarray(0, read));
  });
  fs.closeSync(fd);
};

function split(removeArchive, options = {}) {
  const o = { ...defaults, ...options };
  const archive = path.join(o.dir, 'valencia.pmtiles');
  if (!fs.existsSync(archive)) return;
  const { bytes, all } = planFor(archive, o);
  // The previous set is cut from the archive it names: parts of another archive pass the size check but hold other bytes.
  const sources = all.map((s, i) => (i === 0 || s.hash === all[0].hash ? archive : cacheFile(s.hash, o.cacheDir)));
  sources.forEach((s) => { if (!fs.existsSync(s)) throw new Error(`${s} is missing; run \`npm run fetch:basemap\``); });

  // No manifest while parts are missing: a split that stops half way must not leave one that names parts that are not there.
  fs.rmSync(path.join(o.dir, 'valencia.pmtiles.json'), { force: true });
  stale(o.dir, all).forEach((f) => fs.unlinkSync(f));
  all.forEach((s, i) => cut(sources[i], o.dir, s));
  fs.writeFileSync(path.join(o.dir, 'valencia.pmtiles.json'), JSON.stringify(manifestFor(all, bytes)));
  if (removeArchive) fs.unlinkSync(archive);
  console.log(`  basemap split into ${all[0].parts} parts of ${all[0].chunk / 1024} KiB${all[1] ? ` plus ${all[1].parts} previous parts of ${all[1].chunk / 1024} KiB` : ''}${removeArchive ? ' (archive removed)' : ''}`);
}

module.exports = { split, isCurrent, cacheFile, sha256, CHUNK_SIZE, filesFor, unwanted };

if (require.main === module) split(process.argv.includes('--only-parts'));
