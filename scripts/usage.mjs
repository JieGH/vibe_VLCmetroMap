// `npm run usage` (#324, ADR-0029): writes usage/events.jsonl and usage/reports/ from the Usage Log in D1. `--local` reads the local copy
// instead and writes to usage/local/, because a report is never rewritten and a trial one would stand in the way of the real one.
// The files hold users' words and the repository is public, so usage/ is git-ignored. See docs/usage-log.md.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { explain, runUsage } from './usageCore.mjs';

const exec = promisify(execFile);
const local = process.argv.includes('--local');
const folder = local ? 'usage/local/' : 'usage/';
const dir = fileURLToPath(new URL(`../${folder}`, import.meta.url));
const run = async (args) => (await exec('npx', args, { maxBuffer: 256 * 1024 * 1024, timeout: 120000 })).stdout;

try {
  await runUsage(dir, run, { local });
  console.log(`Wrote ${folder}events.jsonl and the missing reports in ${folder}reports/.`);
} catch (err) {
  console.error(`${explain(err, { local })}${err.writing ? '' : `\nThe old files in ${folder} were left as they were.`}`);
  process.exit(1);
}
