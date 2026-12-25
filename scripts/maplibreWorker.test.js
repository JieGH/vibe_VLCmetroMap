import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const { workerUrl, workerVersion, SRC_WORKER } = createRequire(import.meta.url)('./maplibreWorker.cjs');

describe('worker path (#357)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-'));
  const write = (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };

  it('changes when the worker changes and stays the same when it does not', () => {
    const a = write('a.mjs', 'worker 6.16.0');
    expect(workerUrl(a)).toBe(workerUrl(write('b.mjs', 'worker 6.16.0')));
    expect(workerUrl(a)).not.toBe(workerUrl(write('c.mjs', 'worker 6.17.0')));
    expect(workerUrl(a)).toMatch(/^\/vendor\/maplibre\/[0-9a-f]{10}\/maplibre-gl-worker\.mjs$/);
  });

  it('ships the worker at the hashed path', () => {
    expect(fs.readFileSync(path.join('public', workerUrl(SRC_WORKER)))).toEqual(fs.readFileSync(SRC_WORKER));
  });

  // Pages of v1.29 run its map code, so this file keeps those bytes after a maplibre-gl update. Delete the test with the file.
  it('keeps the v1.29 worker at the flat path', () => {
    expect(workerVersion('public/vendor/maplibre/maplibre-gl-worker.mjs')).toBe('0bf06492bd');
  });
});
