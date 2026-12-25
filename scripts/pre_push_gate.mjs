// Called by scripts/pre-push.sh with Git's lines on stdin. Refuses a push to main that has no passing speed result (#370).
import fs from 'node:fs';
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
const r = decidePush(fs.readFileSync(0, 'utf8'), { passing, changed });
if (!r.ok) console.error(r.message);
process.exit(r.ok ? 0 : 1);
