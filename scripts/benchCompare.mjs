// The speed gate (#370), started by `npm run bench -- compare [--against <commit>] [--only load,tasks,render,session]`.
// It builds this commit (HEAD) and the live commit (origin/main by default) from `git archive` in temporary folders,
// runs the bench modes against both builds one after the other, judges the numbers against the last version and
// against scripts/speed_limits.json, and writes .cache/bench/gate/<sha>.json (pass or fail) for the pre-push hook.
// Ctrl-C, SIGTERM or SIGHUP stops the running child, removes the temporary folders and exits 130 without a result file.
// Test hook: BENCH_GATE_OLD_DIST / BENCH_GATE_NEW_DIST measure a build made elsewhere; such a run writes no result.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { GROUPS } from './benchGroups.mjs';
import { measuresFrom, measureOf, mergeRetry, judge, table, isDoc } from './speedGateCore.mjs';

const { cacheFile } = createRequire(import.meta.url)('./split_basemap.cjs');
const root = path.resolve(import.meta.dirname, '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const die = (msg) => { console.error(msg); process.exit(1); };
const minutes = (t) => `${((Date.now() - t) / 60000).toFixed(1)} min`;

const limits = JSON.parse(fs.readFileSync(path.join(root, 'scripts/speed_limits.json'), 'utf8')).measures;
const only = process.argv.includes('--only') ? (arg('only') ?? '').split(',') : null;
const unknown = (only ?? []).filter((g) => !GROUPS[g]);
if (unknown.length || only?.length === 0) die(`--only takes some of ${Object.keys(GROUPS).join(', ')}${unknown.length ? `, not ${unknown.map((g) => `"${g}"`).join(', ')}` : ''}.`);
const groups = Object.keys(GROUPS).filter((g) => !only || only.includes(g));
const override = process.env.BENCH_GATE_OLD_DIST || process.env.BENCH_GATE_NEW_DIST;
const measured = Object.fromEntries(Object.entries(limits).filter(([, spec]) => groups.includes(spec.group)));

const dirty = git('diff', '--name-only', '--no-renames', 'HEAD').split('\n').filter(Boolean).filter((f) => !isDoc(f));
if (dirty.length) die(`Refusing to measure: tracked files changed and not committed (${dirty.join(', ')}). The gate measures a commit, so commit first.`);
if (!fs.existsSync(path.join(root, '.cache/bench/api.json'))) die('No recording in .cache/bench/api.json: run `npm run bench -- record` first.');

const newSha = git('rev-parse', 'HEAD');
let againstRef = arg('against');
if (!againstRef) { git('fetch', 'origin', 'main'); againstRef = 'origin/main'; }
const oldSha = git('rev-parse', `${againstRef}^{commit}`);
console.log(`Gate: ${newSha.slice(0, 7)} against ${oldSha.slice(0, 7)} (${againstRef}), load average ${os.loadavg().map((x) => x.toFixed(1)).join(' ')}`);

const work = path.join(os.tmpdir(), `xarxa-gate-${process.pid}`);
fs.mkdirSync(work, { recursive: true });

// Every child runs here and is awaited, so a signal reaches this process while it waits. A child gets its own process
// group, so one signal to the child's group stops npm, the bench and the browser under it. The result is the exit code.
let child = null; let stopping = false;
function run(cmd, args, opts) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { ...opts, detached: true });
    child = c;
    c.on('error', () => resolve(-1));
    c.on('close', (code) => { if (child === c) child = null; if (!stopping) resolve(code ?? -1); }); // when stopping, nothing may go on
  });
}
async function stop() {
  if (stopping) return;
  stopping = true;
  const c = child;
  if (c) {
    const gone = new Promise((r) => c.once('close', r));
    const kill = (sig) => { try { process.kill(-c.pid, sig); } catch { /* already gone */ } };
    kill('SIGTERM'); const t = setTimeout(() => kill('SIGKILL'), 5000);
    await gone; clearTimeout(t);
  }
  process.exit(130); // the exit handler removes the temporary folders; no result file is written
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, stop);
process.on('exit', cleanup);

// Both sides are built the same way: the files Git has at that commit, plus what Git ignores and the build needs.
// The basemap parts are not copied, so each version splits the archive with its own script.
async function build(sha, name) {
  const dir = path.join(work, name); fs.mkdirSync(dir);
  const basemap = path.join(root, 'public/basemap');
  const missing = ['valencia.pmtiles', 'fonts', 'sprites'].filter((f) => !fs.existsSync(path.join(basemap, f)));
  if (missing.length) die(`public/basemap lacks ${missing.join(', ')}: the build cannot make the map without them. Run \`npm run fetch:basemap\` first.`);
  const ok = async (cmd, args, opts) => { if (await run(cmd, args, opts) !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed`); };
  await ok('sh', ['-c', `git archive ${sha} | tar -x -C "${dir}"`], { cwd: root, stdio: 'inherit' });
  fs.mkdirSync(path.join(dir, 'public/basemap'), { recursive: true });
  for (const f of ['valencia.pmtiles', 'fonts', 'sprites']) fs.cpSync(path.join(basemap, f), path.join(dir, 'public/basemap', f), { recursive: true });
  // A version with a pin checks the archive against it and cuts its previous parts from the cache, so it gets the
  // archives its own pin names (they can differ from the ones in public/basemap).
  const pinFile = path.join(dir, 'scripts/basemap_pin.json');
  const pin = fs.existsSync(pinFile) ? JSON.parse(fs.readFileSync(pinFile, 'utf8')) : null;
  const pinned = pin ? [pin.sha256, pin.previous?.sha256].filter(Boolean) : [];
  const lacking = pinned.filter((h) => !fs.existsSync(cacheFile(h)));
  if (lacking.length) die(`${sha.slice(0, 7)} pins archive ${lacking[0].slice(0, 12)} which node_modules/.cache/metrovalencia-basemap does not hold. Run \`npm run fetch:basemap\` on that commit first.`);
  if (pin) fs.copyFileSync(cacheFile(pin.sha256), path.join(dir, 'public/basemap/valencia.pmtiles'));
  const sameLock = git('show', `${sha}:package-lock.json`) === fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8').trim();
  const env = { ...process.env, CI: 'true', COMMIT_REF: sha }; // no .git here, so the build is told its commit
  if (sameLock) fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  else await ok('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, env, stdio: 'inherit' });
  const dirCache = path.join(dir, 'node_modules/.cache/metrovalencia-basemap');
  if (!sameLock) { // npm ci made a new node_modules with an empty cache
    fs.mkdirSync(dirCache, { recursive: true });
    for (const h of pinned) fs.copyFileSync(cacheFile(h), cacheFile(h, dirCache));
  }
  await ok('npm', ['run', 'build'], { cwd: dir, env, stdio: ['ignore', 'ignore', 'inherit'] });
  return path.join(dir, 'dist');
}

function cleanup() {
  for (const n of ['old', 'new']) { try { fs.unlinkSync(path.join(work, n, 'node_modules')); } catch { /* not a link */ } }
  fs.rmSync(work, { recursive: true, force: true });
}

const t0 = Date.now();
let dists;
try {
  const same = oldSha === newSha;
  const newDist = process.env.BENCH_GATE_NEW_DIST || await build(newSha, 'new');
  dists = { new: newDist, old: process.env.BENCH_GATE_OLD_DIST || (same && !process.env.BENCH_GATE_NEW_DIST ? newDist : await build(oldSha, 'old')) };
} catch (e) { die(`Build failed: ${e.message.split('\n')[0]}`); }
console.log(`Built in ${minutes(t0)}`);

// One bench process per repetition and side, alternating who goes first, so a slow minute hits both sides.
async function runGroup(group, reps) {
  const t = Date.now(); const values = { old: [], new: [] };
  for (let r = 0; r < reps; r++) for (const side of r % 2 ? ['new', 'old'] : ['old', 'new']) {
    const out = path.join(work, `${group}-${side}-${r}.json`);
    const args = [path.join(root, 'scripts/bench.mjs'), ...GROUPS[group].args, ...(group === 'session' ? [] : ['--reps', '1']), '--out', out];
    const code = await run(process.execPath, args, { cwd: root, env: { ...process.env, BENCH_DIST: dists[side] }, stdio: ['ignore', 'ignore', 'inherit'] });
    if (code === 2) die('A page asked for a path that is not in the recording: a new recording is needed (`npm run bench -- record`).');
    // only a run that exited with 0 counts; any other exit gives no values, whatever it left in its file
    values[side].push(code === 0 && fs.existsSync(out) ? measuresFrom(group, JSON.parse(fs.readFileSync(out, 'utf8'))) : {});
  }
  console.log(`${group}: ${reps} x 2 runs in ${minutes(t)}`);
  const ids = Object.keys(measured).filter((id) => measured[id].group === group);
  const pick = (side) => Object.fromEntries(ids.map((id) => [id, measureOf(values[side].map((v) => v[id]))]));
  return { old: pick('old'), new: pick('new') };
}

let got = { old: {}, new: {} };
for (const g of groups) { const r = await runGroup(g, GROUPS[g].reps); Object.assign(got.old, r.old); Object.assign(got.new, r.new); }
let result = judge(got.old, got.new, measured, oldSha);
const failed = result.lines.filter((l) => !l.ok).map((l) => l.id);
if (failed.length) { // only a second fail counts: the groups with a failed measure run again, and only the failed measures take the new values
  const failedGroups = [...new Set(failed.map((id) => measured[id].group))];
  console.log(`First pass failed in: ${failedGroups.join(', ')}. Running them again with more repetitions.`);
  const second = { old: {}, new: {} };
  for (const g of failedGroups) { const r = await runGroup(g, GROUPS[g].retry); Object.assign(second.old, r.old); Object.assign(second.new, r.new); }
  got = mergeRetry(got, second, failed);
  result = judge(got.old, got.new, measured, oldSha);
}
console.log(table(result));
const seconds = Math.round((Date.now() - t0) / 1000);
console.log(`Whole compare: ${minutes(t0)}`);
if (!only && !override) {
  const dir = path.join(root, '.cache/bench/gate'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${newSha}.json`), JSON.stringify({ commit: newSha, against: oldSha, at: new Date().toISOString(), seconds, pass: result.pass, lines: result.lines }, null, 1));
}
process.exit(result.pass ? 0 : 1);
