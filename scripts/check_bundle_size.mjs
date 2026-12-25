// Fails the build when the first visit grows more than the margin over the size in scripts/speed_limits.json.
// To accept a bigger bundle on purpose, change `baselineBytes` there and say why in the commit.
import fs from 'node:fs';
import path from 'node:path';
import { checkBundleSize } from './bundleSizeCore.mjs';

const root = path.resolve(import.meta.dirname, '..');
const limits = JSON.parse(fs.readFileSync(path.join(root, 'scripts/speed_limits.json'), 'utf8')).firstVisitGzip;
const { ok, total, limit, parts } = checkBundleSize(path.join(root, 'dist'), limits);
for (const [f, n] of Object.entries(parts).sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(8)}  ${f}`);
console.log(`first visit, gzip: ${total} bytes, limit ${limit} (${limits.baselineBytes} + ${limits.marginPct} %)`);
if (!ok) { console.error('The first visit grew past its limit (#355).'); process.exit(1); }
