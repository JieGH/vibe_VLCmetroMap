// `npm run usage` (#324, ADR-0029): writes usage/events.jsonl and usage/reports/ from the Usage Log in D1. `--local` reads the local copy instead, for trying it out.
// The files hold users' words and the repository is public, so usage/ is git-ignored. See docs/usage-log.md.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { explain, runUsage } from './usageCore.mjs';

const exec = promisify(execFile);
const dir = new URL('../usage/', import.meta.url).pathname;
const run = async (args) => (await exec('npx', args, { maxBuffer: 256 * 1024 * 1024, timeout: 120000 })).stdout;

try {
  await runUsage(dir, run, { local: process.argv.includes('--local') });
  console.log('Wrote usage/events.jsonl and the missing reports in usage/reports/.');
} catch (err) {
  console.error(`${explain(err)}\nThe old files in usage/ were left as they were.`);
  process.exit(1);
}
