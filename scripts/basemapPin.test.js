import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fetchPinned } = require('./fetch_basemap.cjs');
const { split, isCurrent, cacheFile } = require('./split_basemap.cjs');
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
