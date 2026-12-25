// The speed gate (#370), started by `npm run bench -- compare [--against <commit>] [--only load,tasks,render,session]`.
// It builds this commit (HEAD) and the live commit (origin/main by default) from `git archive` in temporary folders,
// runs the bench modes against both builds one after the other, judges the numbers against the last version and
// against scripts/speed_limits.json, and writes .cache/bench/gate/<sha>.json for the pre-push hook.
// Test hook: BENCH_GATE_OLD_DIST / BENCH_GATE_NEW_DIST measure a build made elsewhere; such a run writes no result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GROUPS, GROUP_OF } from './benchGroups.mjs';
import { measuresFrom, medianOf, judge, table, isDoc } from './speedGateCore.mjs';

const root = path.resolve(import.meta.dirname, '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const die = (msg) => { console.error(msg); process.exit(1); };
const minutes = (t) => `${((Date.now() - t) / 60000).toFixed(1)} min`;

const limits = JSON.parse(fs.readFileSync(path.join(root, 'scripts/speed_limits.json'), 'utf8')).measures;
const only = arg('only') ? arg('only').split(',') : null;
const groups = Object.keys(GROUPS).filter((g) => !only || only.includes(g));
const override = process.env.BENCH_GATE_OLD_DIST || process.env.BENCH_GATE_NEW_DIST;
const measured = Object.fromEntries(Object.entries(limits).filter(([id]) => groups.includes(GROUP_OF[id])));

const dirty = git('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean).map((l) => l.slice(3)).filter((f) => !isDoc(f));
if (dirty.length) die(`Refusing to measure: tracked files changed and not committed (${dirty.join(', ')}). The gate measures a commit, so commit first.`);
if (!fs.existsSync(path.join(root, '.cache/bench/api.json'))) die('No recording in .cache/bench/api.json: run `npm run bench -- record` first.');

const newSha = git('rev-parse', 'HEAD');
let againstRef = arg('against');
if (!againstRef) { git('fetch', 'origin', 'main'); againstRef = 'origin/main'; }
const oldSha = git('rev-parse', `${againstRef}^{commit}`);
console.log(`Gate: ${newSha.slice(0, 7)} against ${oldSha.slice(0, 7)} (${againstRef}), load average ${os.loadavg().map((x) => x.toFixed(1)).join(' ')}`);

const work = path.join(os.tmpdir(), `xarxa-gate-${process.pid}`);
fs.mkdirSync(work, { recursive: true });

// Both sides are built the same way: the files Git has at that commit, plus what Git ignores and the build needs.
// The basemap parts are not copied, so each version splits the archive with its own script.
function build(sha, name) {
  const dir = path.join(work, name); fs.mkdirSync(dir);
  execFileSync('sh', ['-c', `git archive ${sha} | tar -x -C "${dir}"`], { cwd: root, stdio: 'inherit' });
  fs.mkdirSync(path.join(dir, 'public/basemap'), { recursive: true });
  for (const f of ['valencia.pmtiles', 'valencia.pmtiles.bbox', 'fonts', 'sprites']) if (fs.existsSync(path.join(root, 'public/basemap', f))) fs.cpSync(path.join(root, 'public/basemap', f), path.join(dir, 'public/basemap', f), { recursive: true });
  const sameLock = git('show', `${sha}:package-lock.json`) === fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8').trim();
  const env = { ...process.env, CI: 'true', COMMIT_REF: sha }; // no .git here, so the build is told its commit
  if (sameLock) fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  else execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, env, stdio: 'inherit' });
  execFileSync('npm', ['run', 'build'], { cwd: dir, env, stdio: ['ignore', 'ignore', 'inherit'] });
  return path.join(dir, 'dist');
}

function cleanup() {
  for (const n of ['old', 'new']) { try { fs.unlinkSync(path.join(work, n, 'node_modules')); } catch { /* not a link */ } }
  fs.rmSync(work, { recursive: true, force: true });
}
process.on('exit', cleanup);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));

const t0 = Date.now();
let dists;
try {
  const same = oldSha === newSha;
  const newDist = process.env.BENCH_GATE_NEW_DIST || build(newSha, 'new');
  dists = { new: newDist, old: process.env.BENCH_GATE_OLD_DIST || (same && !process.env.BENCH_GATE_NEW_DIST ? newDist : build(oldSha, 'old')) };
} catch (e) { die(`Build failed: ${e.message.split('\n')[0]}`); }
console.log(`Built in ${minutes(t0)}`);

// One bench process per repetition and side, alternating who goes first, so a slow minute hits both sides.
function runGroup(group, reps) {
  const t = Date.now(); const values = { old: [], new: [] };
  for (let r = 0; r < reps; r++) for (const side of r % 2 ? ['new', 'old'] : ['old', 'new']) {
    const out = path.join(work, `${group}-${side}-${r}.json`);
    const args = [path.join(root, 'scripts/bench.mjs'), ...GROUPS[group].args, ...(group === 'session' ? [] : ['--reps', '1']), '--out', out];
    let code = 0;
    try { execFileSync(process.execPath, args, { cwd: root, env: { ...process.env, BENCH_DIST: dists[side] }, stdio: ['ignore', 'ignore', 'inherit'] }); } catch (e) { code = e.status; }
    if (code === 2) die('A page asked for a path that is not in the recording: a new recording is needed (`npm run bench -- record`).');
    values[side].push(measuresFrom(group, fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null));
  }
  console.log(`${group}: ${reps} x 2 runs in ${minutes(t)}`);
  const ids = Object.keys(measured).filter((id) => GROUP_OF[id] === group);
  const pick = (side) => Object.fromEntries(ids.map((id) => [id, medianOf(values[side].map((v) => v[id]))]));
  return { old: pick('old'), new: pick('new') };
}

const got = { old: {}, new: {} };
const take = (r) => { Object.assign(got.old, r.old); Object.assign(got.new, r.new); };
for (const g of groups) take(runGroup(g, GROUPS[g].reps));
let result = judge(got.old, got.new, measured);
const failedGroups = [...new Set(result.lines.filter((l) => !l.ok).map((l) => GROUP_OF[l.id]))];
if (failedGroups.length) { // only a second fail counts: the groups with a failed line run again, with more repetitions
  console.log(`First pass failed in: ${failedGroups.join(', ')}. Running them again with more repetitions.`);
  for (const g of failedGroups) take(runGroup(g, GROUPS[g].retry));
  result = judge(got.old, got.new, measured);
}
console.log(table(result));
const seconds = Math.round((Date.now() - t0) / 1000);
console.log(`Whole compare: ${minutes(t0)}`);
if (!only && !override) {
  const dir = path.join(root, '.cache/bench/gate'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${newSha}.json`), JSON.stringify({ commit: newSha, against: oldSha, at: new Date().toISOString(), seconds, pass: result.pass, lines: result.lines }, null, 1));
}
process.exit(result.pass ? 0 : 1);
