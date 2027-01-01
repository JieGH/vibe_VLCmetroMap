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
describe('private values', () => {
  const push = (local) => spawnSync(process.execPath, [script], { cwd: repo, input: `refs/heads/x ${local} refs/heads/x ${'0'.repeat(40)}\n`, encoding: 'utf8' });
  const onSide = (name, files, message) => {
    const from = git('rev-parse', 'HEAD');
    for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(repo, f), c);
    git('add', ...Object.keys(files)); git('commit', '-qm', message ?? name);
    const local = git('rev-parse', 'HEAD'); git('reset', '-q', '--hard', from);
    return local;
  };
  beforeAll(() => fs.writeFileSync(path.join(repo, '.env'), 'OWNER_IP_PREFIX=203.0.113.\nTELEGRAM_BOT_TOKEN="123456:abcdef"\nOWNER_DEVICE=\n'));
  afterAll(() => fs.rmSync(path.join(repo, '.env')));
  it('refuses a file with the home address on any branch, and names the setting, not the value', () => {
    const r = push(onSide('ip', { 'x.js': 'const ip = "203.0.113.7";' }));
    expect(r.status).toBe(1); expect(r.stderr).toContain('OWNER_IP_PREFIX'); expect(r.stderr).not.toContain('203.0.113');
  });
  it('refuses a token in quotes and a value in the commit message', () => {
    expect(push(onSide('token', { 'x.js': '123456:abcdef' })).status).toBe(1);
    expect(push(onSide('msg', { 'x.js': 'x' }, 'seen from 203.0.113.9')).status).toBe(1);
  });
  it('refuses a value in the name of an empty file', () => {
    expect(push(onSide('name', { '203.0.113.5.txt': '' })).status).toBe(1);
  });
  it('lets an edit beside a value that is already published through', () => {
    const from = git('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'old.js'), 'a\n203.0.113.\nb\n'); git('add', 'old.js'); git('commit', '-qm', 'old');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const local = onSide('edit', { 'old.js': 'a2\n203.0.113.\nb\n' });
    expect(push(local).status).toBe(0);
    git('update-ref', '-d', 'refs/remotes/origin/main'); git('reset', '-q', '--hard', from);
  });
  it('refuses an address of this computer', () => {
    const own = Object.values(os.networkInterfaces()).flat().find((i) => !i.internal);
    if (own) expect(push(onSide('lan', { 'x.js': own.address })).status).toBe(1);
  });
  it('lets a clean branch and a branch deletion through', () => {
    expect(push(onSide('clean', { 'x.js': 'ok' })).status).toBe(0);
    expect(push('0'.repeat(40)).status).toBe(0);
  });
});
// The installed hook in a tree without the gate script, as on older branches and in the prototype worktree.
describe('pre-push.sh without the gate script', () => {
  const hook = (to) => spawnSync('sh', [path.resolve(import.meta.dirname, 'pre-push.sh')], { cwd: repo, input: `refs/heads/main ${sha.app} ${to} ${sha.readme}\n`, encoding: 'utf8' });
  it('refuses a push to main and says why', () => {
    const r = hook('refs/heads/main');
    expect(r.status).toBe(1); expect(r.stderr).toContain('speed gate');
  });
  it('lets a push to another branch through', () => {
    expect(hook('refs/heads/feature').status).toBe(0);
  });
});
describe('pre-push.sh where node is not found (a Git client)', () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'no-node-'));
  for (const tool of ['git', 'grep']) fs.symlinkSync(execFileSync('/bin/sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim(), path.join(bin, tool));
  const root = path.resolve(import.meta.dirname, '..'); // this checkout has the gate
  const push = (to) => spawnSync('/bin/sh', [path.join(import.meta.dirname, 'pre-push.sh')], { cwd: root, env: { PATH: bin }, input: `refs/heads/x ${'a'.repeat(40)} ${to} ${'b'.repeat(40)}\n`, encoding: 'utf8' });
  it('lets another branch through and refuses main with the reason', () => {
    expect(push('refs/heads/x').status).toBe(0);
    const main = push('refs/heads/main');
    expect(main.status).toBe(1);
    expect(main.stderr).toMatch(/no node/);
  });
});

describe('install_pre_push.sh', () => {
  const dest = () => path.join(repo, '.git/hooks/pre-push');
  const install = () => spawnSync('sh', [path.resolve(import.meta.dirname, 'install_pre_push.sh')], { cwd: repo });
  it('renews our own older hook and leaves any other hook alone', () => {
    fs.mkdirSync(path.dirname(dest()), { recursive: true });
    fs.writeFileSync(dest(), '#!/bin/sh\n# Speed gate (#370). an older copy\n'); install();
    expect(fs.readFileSync(dest(), 'utf8')).toBe(fs.readFileSync(path.resolve(import.meta.dirname, 'pre-push.sh'), 'utf8'));
    fs.writeFileSync(dest(), '#!/bin/sh\necho mine\n'); install();
    expect(fs.readFileSync(dest(), 'utf8')).toContain('echo mine');
    fs.rmSync(dest());
  });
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
