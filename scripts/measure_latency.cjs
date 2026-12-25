// Reproducible latency measurements for the live map website.
//
// Every number it prints is taken against a server you name with --base, so a
// before/after comparison is only valid if both runs used the same host, the
// same port and the same mode flags. Measure against the machine's LAN address
// (http://192.168.x.x:4173), not localhost, so the network path is real.
//
// Usage:
//   node scripts/measure_latency.cjs proxy   --base URL [--rounds 3] [--out f.json]
//       GET {base}/api/metro/horarios-prevision-3/{id} for every Major Station
//       (the Strategic Hubs are the first four of them), --rounds times over.
//   node scripts/measure_latency.cjs fgv     [--rounds 3] [--out f.json]
//       The same requests straight to FGV, so the proxy's overhead is visible.
//
// Request volume stays small on purpose: FGV is someone else's server. proxy
// and fgv send ~60 requests per run at concurrency 3. The page timings moved to
// scripts/bench.mjs (`npm run bench`).

const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const live = require('../src/data/live_stations.json');

const FGV_PREVISION_URL = 'https://www.fgv.es/fgv/app/es/api/v1/V/horarios-prevision-3';
// The app abandons an attempt after 4 s (arrivalStore.js); a request with no
// answer by then is what this script calls a hang.
const HANG_MS = 4000;
const CONCURRENCY = 3;

// Major Stations already include the Strategic Hubs; dedupe defensively.
const STATIONS = [...new Map([...live.strategicHubs, ...live.majorStations].map(s => [s.id, s])).values()];

// ── CLI ──────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const [mode, ...rest] = argv;
  const opts = { mode, rounds: 3 };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--base') opts.base = rest[++i].replace(/\/$/, '');
    else if (a === '--out') opts.out = rest[++i];
    else if (['--rounds'].includes(a)) opts[a.slice(2)] = Number(rest[++i]);
    else throw new Error(`Unknown argument ${a}`);
  }
  return opts;
}

// ── Statistics ───────────────────────────────────────────────────────────────

function pct(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarise(values) {
  const s = values.filter(v => v !== null && v !== undefined && Number.isFinite(v)).sort((a, b) => a - b);
  if (s.length === 0) return { n: 0 };
  const r = (v) => Math.round(v * 100) / 100;
  return {
    n: s.length, min: r(s[0]), p50: r(pct(s, 50)), p90: r(pct(s, 90)), p95: r(pct(s, 95)),
    p99: r(pct(s, 99)), max: r(s[s.length - 1]), mean: r(s.reduce((a, b) => a + b, 0) / s.length),
  };
}

// ── proxy / fgv ──────────────────────────────────────────────────────────────

async function timedGet(url) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(HANG_MS),
    });
    const body = await res.json().catch(() => null);
    const ms = performance.now() - t0;
    const ok = res.ok && body && Array.isArray(body.previsiones);
    return { ms, status: res.status, kind: ok ? 'ok' : 'error' };
  } catch (err) {
    const ms = performance.now() - t0;
    const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { ms, status: null, kind: timedOut ? 'hang' : 'error', error: String(err.name || err) };
  }
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }));
  return results;
}

async function measureHttp(label, urlFor, rounds) {
  const samples = [];
  const startedAt = Date.now();
  for (let round = 1; round <= rounds; round++) {
    const done = await pool(STATIONS, CONCURRENCY, async (st) => ({ id: st.id, round, ...(await timedGet(urlFor(st.id))) }));
    samples.push(...done);
  }
  const answered = samples.filter(s => s.kind === 'ok').map(s => s.ms);
  const withHangs = samples.map(s => (s.kind === 'hang' ? HANG_MS : s.ms));
  const hangs = samples.filter(s => s.kind === 'hang').length;
  const errors = samples.filter(s => s.kind === 'error').length;
  return {
    mode: label,
    startedAt: new Date(startedAt).toISOString(),
    stations: STATIONS.length, rounds, requests: samples.length, concurrency: CONCURRENCY,
    hangThresholdMs: HANG_MS,
    answeredMs: summarise(answered),
    // Hangs counted at the threshold: what a caller waiting HANG_MS experiences.
    allWithHangsAtThresholdMs: summarise(withHangs),
    hangs, hangRate: hangs / samples.length,
    errors, errorRate: errors / samples.length,
    samples,
  };
}

// ── reporting ────────────────────────────────────────────────────────────────

function printHttp(r) {
  const a = r.answeredMs; const h = r.allWithHangsAtThresholdMs;
  console.log(`\n${r.mode}: ${r.requests} requests, ${r.stations} stations x ${r.rounds} rounds, concurrency ${r.concurrency}`);
  console.log('                 n     p50     p90     p99     max   (ms)');
  console.log(`answered only  ${String(a.n).padStart(4)} ${String(a.p50).padStart(7)} ${String(a.p90).padStart(7)} ${String(a.p99).padStart(7)} ${String(a.max).padStart(7)}`);
  console.log(`hangs at ${HANG_MS}  ${String(h.n).padStart(4)} ${String(h.p50).padStart(7)} ${String(h.p90).padStart(7)} ${String(h.p99).padStart(7)} ${String(h.max).padStart(7)}`);
  console.log(`hangs (> ${HANG_MS} ms): ${r.hangs} (${(r.hangRate * 100).toFixed(1)}%)   errors: ${r.errors} (${(r.errorRate * 100).toFixed(1)}%)`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let result;
  if (opts.mode === 'proxy') {
    if (!opts.base) throw new Error('proxy mode needs --base');
    result = await measureHttp('proxy', id => `${opts.base}/api/metro/horarios-prevision-3/${id}`, opts.rounds);
    printHttp(result);
  } else if (opts.mode === 'fgv') {
    result = await measureHttp('fgv', id => `${FGV_PREVISION_URL}/${id}`, opts.rounds);
    printHttp(result);
  } else {
    console.error('Usage: node scripts/measure_latency.cjs <proxy|fgv> --base URL [options]');
    process.exit(2);
  }
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(projectRoot, opts.out)), { recursive: true });
    fs.writeFileSync(path.resolve(projectRoot, opts.out), JSON.stringify(result, null, 2));
    console.log(`\nwrote ${opts.out}`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
