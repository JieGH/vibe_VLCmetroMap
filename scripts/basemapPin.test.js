import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { execFile } = require('node:child_process');
const { fetchPinned, pinFor } = require('./fetch_basemap.cjs');
const { split, isCurrent, cacheFile, CHUNK_SIZE } = require('./split_basemap.cjs');
const pin = require('./basemap_pin.json');
const region = require('../src/data/map_region.json');

const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'basemap-'));
const noise = (n, seed) => Buffer.from(Array.from({ length: n }, (_, i) => (i * seed + (i >> 3)) % 251));
const servers = [];
const serve = (body) => new Promise((resolve) => {
  const server = http.createServer((_, res) => res.end(body)).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}/valencia.pmtiles`));
  servers.push(server);
});
afterEach(() => { servers.splice(0).forEach((s) => s.close()); });

describe('the pin', () => {
  it('names the region the app shows and a release asset of this repository', () => {
    expect(pin.bbox).toBe(region.networkBbox.join(','));
    expect(pin.url).toBe(`https://github.com/JieGH/vibe_VLCmetroMap/releases/download/basemap-${pin.sha256.slice(0, 12)}/valencia.pmtiles`);
  });
});

describe('fetchPinned', () => {
  const entryFor = async (bytes) => ({ sha256: hashOf(bytes), bytes: bytes.length, url: await serve(bytes) });
  it('downloads the pinned file once and reuses the cached copy', async () => {
    const bytes = noise(5000, 7);
    const entry = await entryFor(bytes);
    const cacheDir = tmp();
    const file = await fetchPinned(entry, cacheDir);
    expect(file).toBe(cacheFile(entry.sha256, cacheDir));
    expect(fs.readFileSync(file).equals(bytes)).toBe(true);
    servers.splice(0).forEach((s) => s.close());
    expect(await fetchPinned({ ...entry, url: 'http://127.0.0.1:1/gone' }, cacheDir)).toBe(file);
  });
  it('refuses a file with another checksum and caches nothing', async () => {
    const entry = { ...(await entryFor(noise(5000, 7))), sha256: hashOf('other') };
    const cacheDir = tmp();
    await expect(fetchPinned(entry, cacheDir)).rejects.toThrow(/not the pinned archive/);
    expect(fs.readdirSync(cacheDir)).toEqual([]);
  });
});

describe('split and isCurrent', () => {
  const SIZE = 10_000;
  const setup = (previousArchive) => {
    const dir = tmp();
    const archive = noise(SIZE, 7);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), archive);
    const prev = previousArchive || archive;
    const options = {
      dir, chunkSize: 1024, cacheDir: tmp(),
      pin: { previous: { sha256: hashOf(prev), bytes: prev.length, layout: 'legacy', chunkSize: 4096 } },
    };
    return { dir, archive, prev, options };
  };
  const join = (dir, files) => Buffer.concat(files.map((f) => fs.readFileSync(path.join(dir, f))));
  const names = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

  it('cuts the current parts into parts/ and the previous parts beside the archive', () => {
    const { dir, archive, options } = setup();
    split(false, options);
    const version = `${hashOf(archive).slice(0, 12)}-1k`;
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'valencia.pmtiles.json'), 'utf8'));
    expect(manifest).toEqual({ size: SIZE, chunkSize: 1024, parts: 10, version, previous: `${hashOf(archive).slice(0, 12)}-4k` });
    expect(join(dir, names(`parts/valencia.${version}.p`, 10)).equals(archive)).toBe(true);
    expect(join(dir, names('valencia.pmtiles.p', 3)).equals(archive)).toBe(true);
    expect(isCurrent(options)).toBe(true);
  });
  it('cuts the previous parts from the archive the pin names, not from the current one', () => {
    const other = noise(8000, 11);
    const { dir, options } = setup(other);
    fs.writeFileSync(cacheFile(hashOf(other), options.cacheDir), other);
    split(false, options);
    expect(join(dir, names('valencia.pmtiles.p', 2)).equals(other)).toBe(true);
  });
  it('turns a folder of 512 KiB-style parts into the new parts and removes the stale ones of both styles', () => {
    const { dir, options } = setup();
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles.json'), JSON.stringify({ size: SIZE, chunkSize: 4096, parts: 3 }));
    names('valencia.pmtiles.p', 6).forEach((f) => fs.writeFileSync(path.join(dir, f), 'old'));
    fs.mkdirSync(path.join(dir, 'parts'));
    fs.writeFileSync(path.join(dir, 'parts/valencia.old-64k.p0'), 'old');
    expect(isCurrent(options)).toBe(false);
    split(false, options);
    expect(isCurrent(options)).toBe(true);
    expect(fs.existsSync(path.join(dir, 'valencia.pmtiles.p5'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'parts/valencia.old-64k.p0'))).toBe(false);
  });
  it('splits again when a part is missing, or when the archive or the part size changed', () => {
    const { dir, archive, options } = setup();
    split(false, options);
    fs.unlinkSync(path.join(dir, `parts/valencia.${hashOf(archive).slice(0, 12)}-1k.p4`));
    expect(isCurrent(options)).toBe(false);
    split(false, options);
    expect(isCurrent({ ...options, chunkSize: 2048 })).toBe(false);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), noise(SIZE, 13));
    expect(isCurrent(options)).toBe(false);
  });
  it('removes the archive when asked, after cutting', () => {
    const { dir, options } = setup();
    split(true, options);
    expect(fs.existsSync(path.join(dir, 'valencia.pmtiles'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'valencia.pmtiles.json'))).toBe(true);
  });
});

describe('the next archive change', () => {
  it('prints the whole new pin, with today\'s pin as the versioned previous one', () => {
    const built = { sha256: 'ab'.repeat(32), bytes: 123, bbox: '1,2,3,4', maxzoom: 13 };
    const next = pinFor(built, pin);
    expect(next).toEqual({
      note: pin.note,
      ...built,
      url: 'https://github.com/JieGH/vibe_VLCmetroMap/releases/download/basemap-abababababab/valencia.pmtiles',
      previous: { sha256: pin.sha256, bytes: pin.bytes, url: pin.url, layout: 'versioned', chunkSize: CHUNK_SIZE },
    });
  });
});

describe('split with a versioned previous archive of another release', () => {
  it('keeps the parts of the release before, cut from its own archive', () => {
    const dir = tmp(); const cacheDir = tmp();
    const current = noise(10_000, 7); const before = noise(6000, 11);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), current);
    fs.writeFileSync(cacheFile(hashOf(before), cacheDir), before);
    const options = { dir, cacheDir, chunkSize: 1024, pin: { previous: { sha256: hashOf(before), bytes: before.length, layout: 'versioned', chunkSize: 2048 } } };
    split(false, options);
    const old = `parts/valencia.${hashOf(before).slice(0, 12)}-2k.p`;
    const joined = Buffer.concat([0, 1, 2].map((i) => fs.readFileSync(path.join(dir, `${old}${i}`))));
    expect(joined.equals(before)).toBe(true);
    expect(fs.existsSync(path.join(dir, `parts/valencia.${hashOf(current).slice(0, 12)}-1k.p9`))).toBe(true);
    expect(isCurrent(options)).toBe(true);
  });
  it('leaves no manifest when the cutting stops half way', () => {
    const dir = tmp(); const cacheDir = tmp();
    const current = noise(10_000, 7); const before = noise(6000, 11);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), current);
    fs.writeFileSync(cacheFile(hashOf(before), cacheDir), before);
    const previous = { sha256: hashOf(before), bytes: before.length, layout: 'versioned', chunkSize: 2048 };
    split(false, { dir, cacheDir, chunkSize: 1024, pin: { previous } });
    expect(fs.existsSync(path.join(dir, 'valencia.pmtiles.json'))).toBe(true);
    expect(() => split(false, { dir, cacheDir, chunkSize: 512, pin: { previous: { ...previous, bytes: 5000 } } })).toThrow(/is not 5000 bytes/);
    expect(fs.existsSync(path.join(dir, 'valencia.pmtiles.json'))).toBe(false);
  });
});

// The real scripts as child processes in a copy of the folder layout, with a pin of our own.
describe('a failed or wrong download', () => {
  const run = (root, script, env) => new Promise((resolve) => {
    const clean = { ...process.env }; delete clean.CI; delete clean.WORKERS_CI;
    execFile(process.execPath, [path.join(root, 'scripts', script)], { env: { ...clean, ...env }, cwd: root }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: stdout + stderr }));
  });
  const folder = (url, bytes = Buffer.from('the pinned archive')) => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'scripts')); fs.mkdirSync(path.join(root, 'src/data'), { recursive: true });
    for (const f of ['fetch_basemap.cjs', 'prepare_basemap.cjs', 'split_basemap.cjs']) fs.copyFileSync(path.join(__dirname, f), path.join(root, 'scripts', f));
    fs.copyFileSync(path.join(__dirname, '../src/data/map_region.json'), path.join(root, 'src/data/map_region.json'));
    fs.writeFileSync(path.join(root, 'scripts/basemap_pin.json'), JSON.stringify({ sha256: hashOf(bytes), bytes: bytes.length, bbox: '', maxzoom: 13, url }));
    return root;
  };
  it('stops fetch:basemap with exit 1 in CI when the address is unreachable', async () => {
    const { code } = await run(folder('http://127.0.0.1:1/valencia.pmtiles'), 'fetch_basemap.cjs', { CI: 'true' });
    expect(code).toBe(1);
  });
  it('stops fetch:basemap with exit 1 in CI when the file is not the pinned one', async () => {
    const root = folder(await serve(Buffer.from('some other file')));
    const { code, out } = await run(root, 'fetch_basemap.cjs', { CI: 'true' });
    expect(code).toBe(1);
    expect(out).toMatch(/not the pinned archive/);
    expect(fs.existsSync(path.join(root, 'public/basemap/valencia.pmtiles'))).toBe(false);
  });
  it('fills an empty cache from the archive it reuses, because the speed gate reads the cache (npm ci empties it)', async () => {
    const bytes = Buffer.from('the pinned archive'); const root = folder('http://127.0.0.1:1/valencia.pmtiles', bytes); const base = path.join(root, 'public/basemap');
    const put = (f, b) => { fs.mkdirSync(path.dirname(path.join(base, f)), { recursive: true }); fs.writeFileSync(path.join(base, f), b); };
    put('valencia.pmtiles', bytes); // fonts and sprites are there too, so nothing goes to the network
    for (const s of ['Regular', 'Medium', 'Italic']) for (const r of ['0-255', '256-511', '8192-8447']) put(`fonts/Noto Sans ${s}/${r}.pbf`, 'x');
    for (const s of ['light', 'dark', 'light@2x', 'dark@2x']) for (const e of ['json', 'png']) put(`sprites/${s}.${e}`, 'x');
    expect((await run(root, 'fetch_basemap.cjs', {})).code).toBe(0);
    expect(fs.readFileSync(path.join(root, 'node_modules/.cache/metrovalencia-basemap', `valencia-${hashOf(bytes).slice(0, 12)}.pmtiles`))).toEqual(bytes);
  });
  it('stops the build on Workers when the fetch fails', async () => {
    const { code } = await run(folder('http://127.0.0.1:1/valencia.pmtiles'), 'prepare_basemap.cjs', { WORKERS_CI: '1' });
    expect(code).toBe(1);
  });
  it('stops the build when the local archive is not the pinned one, and builds without any archive', async () => {
    const root = folder('http://127.0.0.1:1/valencia.pmtiles');
    expect((await run(root, 'prepare_basemap.cjs', {})).code).toBe(0);
    fs.mkdirSync(path.join(root, 'public/basemap'), { recursive: true });
    fs.writeFileSync(path.join(root, 'public/basemap/valencia.pmtiles'), 'an older archive');
    const { code, out } = await run(root, 'prepare_basemap.cjs', {});
    expect(code).toBe(1);
    expect(out).toMatch(/npm run fetch:basemap/);
  });
  it('stops the build when the archive is there and an icon sheet is missing (#457)', async () => {
    const bytes = Buffer.from('the pinned archive'); const root = folder('http://127.0.0.1:1/valencia.pmtiles', bytes); const base = path.join(root, 'public/basemap');
    fs.mkdirSync(path.join(base, 'sprites'), { recursive: true });
    fs.writeFileSync(path.join(base, 'valencia.pmtiles'), bytes);
    const sheets = ['light', 'dark', 'light@2x', 'dark@2x'].flatMap((s) => [`${s}.json`, `${s}.png`]);
    for (const f of sheets) fs.writeFileSync(path.join(base, 'sprites', f), 'x');
    expect((await run(root, 'prepare_basemap.cjs', {})).code).toBe(0);
    for (const f of sheets) {
      fs.unlinkSync(path.join(base, 'sprites', f));
      const { code, out } = await run(root, 'prepare_basemap.cjs', {});
      expect(code, f).toBe(1);
      expect(out).toMatch(/npm run fetch:basemap/);
      fs.writeFileSync(path.join(base, 'sprites', f), 'x');
    }
  });
});

// The apps get dist/ copied whole; the trim script drops what they never read (#359).
describe('trim_app_basemap', () => {
  const trim = (dir) => new Promise((resolve) => {
    execFile(process.execPath, [path.join(__dirname, 'trim_app_basemap.cjs')], { env: { ...process.env, CAPACITOR_WEB_DIR: path.dirname(dir) } }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: stdout + stderr }));
  });
  // A web folder as split() leaves it: archive, current parts, previous parts, manifest, and a font that must stay.
  const inWebDir = () => { const dir = path.join(tmp(), 'basemap'); fs.mkdirSync(dir); return dir; };
  const webFolder = () => {
    const dir = inWebDir(); const archive = noise(10_000, 7);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), archive);
    split(false, { dir, chunkSize: 1024, cacheDir: tmp(), pin: { previous: { sha256: hashOf(archive), bytes: archive.length, layout: 'legacy', chunkSize: 4096 } } });
    fs.mkdirSync(path.join(dir, 'fonts'));
    fs.writeFileSync(path.join(dir, 'fonts/a.pbf'), 'x');
    return dir;
  };
  const left = (dir) => fs.readdirSync(dir, { recursive: true }).sort();

  it('removes the archive and the previous parts and keeps the manifest, the current parts and the fonts', async () => {
    const dir = webFolder();
    expect((await trim(dir)).code).toBe(0);
    const files = left(dir);
    expect(files).not.toContain('valencia.pmtiles');
    expect(files.filter((f) => /^valencia\.pmtiles\.p\d+$/.test(f))).toEqual([]);
    expect(files.filter((f) => f.startsWith('parts/')).length).toBe(10);
    expect(files).toContain('valencia.pmtiles.json');
    expect(files).toContain('fonts/a.pbf');
  });
  it('removes a part in parts/ that the manifest does not name', async () => {
    const dir = webFolder();
    fs.writeFileSync(path.join(dir, 'parts/valencia.old-64k.p0'), 'old');
    await trim(dir);
    expect(left(dir)).not.toContain('parts/valencia.old-64k.p0');
  });
  it('can run twice', async () => {
    const dir = webFolder();
    await trim(dir);
    const once = left(dir);
    expect((await trim(dir)).code).toBe(0);
    expect(left(dir)).toEqual(once);
  });
  it('does nothing without a manifest', async () => {
    const dir = inWebDir();
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles'), 'x');
    expect((await trim(dir)).code).toBe(0);
    expect(left(dir)).toEqual(['valencia.pmtiles']);
  });
  it('stops and deletes nothing when the manifest lacks its sizes', async () => {
    const dir = webFolder();
    const before = left(dir);
    fs.writeFileSync(path.join(dir, 'valencia.pmtiles.json'), JSON.stringify({ version: 'v1' }));
    expect((await trim(dir)).code).not.toBe(0);
    expect(left(dir)).toEqual(before);
  });
  it('stops and deletes nothing when a current part is missing or has the wrong size', async () => {
    const dir = webFolder();
    const before = left(dir);
    const part = fs.readdirSync(path.join(dir, 'parts'))[3];
    fs.writeFileSync(path.join(dir, 'parts', part), 'short');
    const wrong = await trim(dir);
    expect(wrong.code).not.toBe(0);
    expect(wrong.out).toMatch(/parts/);
    fs.unlinkSync(path.join(dir, 'parts', part));
    expect((await trim(dir)).code).not.toBe(0);
    expect(left(dir)).toEqual(before.filter((f) => f !== `parts/${part}`));
  });
});
