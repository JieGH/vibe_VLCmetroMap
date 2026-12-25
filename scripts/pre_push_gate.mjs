// Called by .githooks/pre-push with Git's lines on stdin. Refuses a push to main that has no passing speed result (#370).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decidePush } from './speedGateCore.mjs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const dir = path.join(git('rev-parse', '--show-toplevel'), '.cache/bench/gate');
const passing = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^[0-9a-f]{40}\.json$/.test(f)).filter((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).pass === true).map((f) => f.slice(0, 40)) : [];
const changed = (a, b) => { try { return git('diff', '--name-only', `${a}..${b}`).split('\n').filter(Boolean); } catch { return null; } };
const r = decidePush(fs.readFileSync(0, 'utf8'), { passing, changed });
if (!r.ok) console.error(r.message);
process.exit(r.ok ? 0 : 1);
