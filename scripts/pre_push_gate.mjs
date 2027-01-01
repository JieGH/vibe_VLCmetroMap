// Called by scripts/pre-push.sh with Git's lines on stdin. Refuses any push that would publish a private value of .env or an
// address of this computer (the repository is public), and a push to main that has no passing speed result (#370).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decidePush } from './speedGateCore.mjs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const dir = path.join(git('rev-parse', '--show-toplevel'), '.cache/bench/gate');
// A result file that cannot be read counts as not passing; it must never crash the hook.
const passing = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /^[0-9a-f]{40}\.json$/.test(f)).flatMap((f) => {
  try { const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return r.pass === true && r.commit === f.slice(0, 40) && typeof r.against === 'string' ? [{ commit: r.commit, against: r.against }] : []; } catch { return []; }
});
// --no-renames lists the old name of a moved file too, so src/ moved to docs/ is not documents only.
const changed = (a, b) => { try { return git('diff', '--name-only', '--no-renames', `${a}..${b}`).split('\n').filter(Boolean); } catch { return null; } };
const input = fs.readFileSync(0, 'utf8');

// shortcut: knows the home address saved in .env, so renew OWNER_IP_PREFIX when the provider changes it.
const top = git('rev-parse', '--show-toplevel');
const env = fs.existsSync(path.join(top, '.env')) ? fs.readFileSync(path.join(top, '.env'), 'utf8') : '';
const secrets = [
  ...[...env.matchAll(/^(OWNER_\w+|\w*TOKEN)=["']?(.{6,}?)["']?\s*$/gm)].map(([, name, value]) => [name, value]),
  ...Object.values(os.networkInterfaces()).flat().filter((i) => !i.internal).map((i) => ['a network address of this computer', i.address]),
];
for (const line of input.split('\n').filter(Boolean)) {
  const local = line.split(' ')[1];
  if (/^0+$/.test(local)) continue; // deletes a branch
  // Every commit that GitHub does not have yet: its message, its file names and its added lines. A value removed again later would still be public.
  const news = execFileSync('git', ['log', '-p', '-U0', '-m', '--no-renames', '--no-color', '--no-ext-diff', '--text', '--format=+%H %an %ae%n%w(0,1,1)%B', local, '--not', '--remotes'], { encoding: 'utf8', maxBuffer: 2 ** 30 })
    .split('\n').filter((l) => /^([+ ]|diff --git )/.test(l)).concat(line).join('\n'); // file and branch names too
  const found = secrets.filter(([, value]) => news.includes(value)).map(([name]) => name);
  if (found.length) {
    console.error(`Push refused: it would publish private data (${[...new Set(found)].join(', ')}). Remove it from the commits, not only in a later one.`);
    process.exit(1);
  }
}

const r = decidePush(input, { passing, changed });
if (!r.ok) console.error(r.message);
process.exit(r.ok ? 0 : 1);
