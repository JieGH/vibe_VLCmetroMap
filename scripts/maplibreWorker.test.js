import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const { workerUrl, SRC_WORKER } = createRequire(import.meta.url)('./maplibreWorker.cjs');

describe('worker path (#357)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-'));
  const write = (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };

  it('changes when the worker changes and stays the same when it does not', () => {
    const a = write('a.mjs', 'worker 6.16.0');
    expect(workerUrl(a)).toBe(workerUrl(write('b.mjs', 'worker 6.16.0')));
    expect(workerUrl(a)).not.toBe(workerUrl(write('c.mjs', 'worker 6.17.0')));
    expect(workerUrl(a)).toMatch(/^\/vendor\/maplibre\/[0-9a-f]{10}\/maplibre-gl-worker\.mjs$/);
  });

  it('names the file that ships in public/ for the installed maplibre-gl', () => {
    expect(fs.existsSync(path.join('public', workerUrl(SRC_WORKER)))).toBe(true);
  });

  it('is the only copy: no worker beside it for an older folder or the old flat path', () => {
    const found = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : found.push(path.join(d, e.name))));
    walk('public/vendor/maplibre');
    expect(found).toEqual([path.join('public', workerUrl(SRC_WORKER))]);
  });
});
