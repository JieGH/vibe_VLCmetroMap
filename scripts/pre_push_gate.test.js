import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// The real hook script against a small temporary repository.
const script = path.resolve(import.meta.dirname, 'pre_push_gate.mjs');
let repo; const sha = {};
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
const commit = (name, files, remove = []) => {
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), c); }
  for (const f of remove) fs.rmSync(path.join(repo, f));
  git('add', '-A'); git('commit', '-qm', name); sha[name] = git('rev-parse', 'HEAD');
};
const writeResult = (c, body) => { const d = path.join(repo, '.cache/bench/gate'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${c}.json`), typeof body === 'string' ? body : JSON.stringify(body)); };
const run = (local, remote) => spawnSync(process.execPath, [script], { cwd: repo, input: `refs/heads/main ${local} refs/heads/main ${remote}\n`, encoding: 'utf8' });

beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-test-'));
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  commit('base', { 'src/a.js': 'export const a = 1;\n'.repeat(5) });
  commit('moved', { 'docs/a.js': 'export const a = 1;\n'.repeat(5) }, ['src/a.js']);
  commit('readme', { 'README.md': 'x' });
  commit('app', { 'src/b.js': 'b' });
});
afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));

describe('pre_push_gate.mjs', () => {
  it('does not count a move from src/ to docs/ as documents only', () => {
    expect(run(sha.moved, sha.base).status).toBe(1);
  });
  it('lets a documents-only push through', () => {
    expect(run(sha.readme, sha.moved).status).toBe(0);
  });
  it('opens the push with a passing result measured against the live commit', () => {
    writeResult(sha.app, { commit: sha.app, against: sha.readme, pass: true });
    expect(run(sha.app, sha.readme).status).toBe(0);
  });
  it('refuses a passing result against itself', () => {
    writeResult(sha.app, { commit: sha.app, against: sha.app, pass: true });
    expect(run(sha.app, sha.readme).status).toBe(1);
  });
  it('refuses a failing result and does not crash on a corrupt file', () => {
    writeResult(sha.app, { commit: sha.app, against: sha.readme, pass: false });
    expect(run(sha.app, sha.readme).status).toBe(1);
    writeResult(sha.app, '{not json');
    const r = run(sha.app, sha.readme);
    expect(r.status).toBe(1); expect(r.stderr).toContain('refused');
  });
});
