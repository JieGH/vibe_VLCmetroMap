// Bench for the speed work of roadmap #369. It serves dist/ over HTTP/2 the way Cloudflare does (cache headers read from
// dist/_headers, single-page fallback, gzip) and times the app under fixed network and CPU conditions. Operator APIs are
// recorded once from the live site into .cache/bench/api.json and replayed from then on, so a run puts no load on an
// operator; the page's clock is set to the recording time so departed flights stay on the board. Telemetry and feedback are
// answered here and never forwarded, so a run adds no Usage Log rows.
//
//   CI=true npm run build && npm run bench -- load    [--reps 5] [--nets slow4g,...] [--out f.json]   first and repeat visit
//   npm run bench -- tasks   [--reps 5] [--nets good4g] [--cpu 12] [--only flights,...]               the main things people do
//                                                  routeWarm [--warm 8000] [--save-data] [--locate]: the route task after the Station stayed open that many ms; --locate: the person is already located (#363)
//                                                  secondStation [--gap 1000] [--second 1] [--log-requests], panAfterStation [--gap 1000]: what the background load costs while the arrivals of a second Station or new map parts load (#363). Not in the default tasks.
//                                                  streetZoom: the map is pinched in to street level (zoom about 16, small street names); done = from the start of the gesture to the last map part or draw, after = done minus the gesture's end, parts = map parts loaded. In the speed gate (#451), not in the default tasks.
//                                                  zoomOut (#510): 0.6 s from zoom 15.5 to 11 at 4 places not seen before, 3 passes (about a minute). emptyMs: time with more than 2 % of the screen on neither a tile nor the Region Picture; emptyPct: its largest share; roughMs: picture only; late: frames over 34 ms; done: until the tiles are there. The browser is held on the Mac's slow cores (taskpolicy -b), because Chrome's CPU throttle does not reach the map worker; it is not a phone. Runs alone, not in the default tasks or the speed gate.
//   npm run bench -- render  [--reps 3] [--cpu 12] [--only dpr2,...]                                    frames and main-thread cost
//                                                  street: the same drags after a pinch in to street level, no Station tapped. Not in `record`.
//   npm run bench -- session [--cycles 40]                                                              memory after long use
//   npm run bench -- compare [--against <commit>]                                                      the speed gate: this commit against the live one and the fixed limits (#370)
//   npm run bench -- record                                                                             a fresh recording of the operators (the only way to record)
// Common: --view phone|desktop, --api-ms 400 (how long an operator takes to answer; FGV's median through our proxy).
//
// Needs Playwright in the npx cache (run `npx playwright --version` once).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http2 from 'node:http2';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { parseHeaders, cacheControlFor, shiftDate, zoomSummary } from './benchCore.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const dist = process.env.BENCH_DIST || path.join(root, 'dist'); // BENCH_DIST: the compare mode measures a build made elsewhere
const tmp = path.join(os.tmpdir(), 'xarxa-perf-bench'); // certificate and screenshots
const cacheDir = path.join(root, '.cache/bench'); // git-ignored; the recording lives here
fs.mkdirSync(tmp, { recursive: true }); fs.mkdirSync(cacheDir, { recursive: true });
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const mode = process.argv[2];
if (mode === 'compare') await import('./benchCompare.mjs'); // runs the others as child processes and exits
if (!['load', 'tasks', 'render', 'session', 'record'].includes(mode)) { console.error('usage: npm run bench -- load|tasks|render|session|record|compare'); process.exit(1); }
const recording = Boolean(process.env.BENCH_RECORD_TO); // set only by the record mode for its child runs: an unknown path goes to the live site once and is kept
// zoomOut needs its own browser and a hook into the map, so it runs alone.
const zoomOut = mode === 'tasks' && arg('only', '').split(',').includes('zoomOut');
if (zoomOut && arg('only') !== 'zoomOut') { console.error('zoomOut runs alone: --only zoomOut'); process.exit(1); }
const slowCores = zoomOut && fs.existsSync('/usr/sbin/taskpolicy');
if (zoomOut && !slowCores) console.error('taskpolicy is missing: zoomOut runs on all cores, so its numbers do not compare with a slow-core run.');
const reps = Number(arg('reps', zoomOut ? 3 : mode === 'render' ? 3 : 5));

// ── conditions ──
const NETS = {
  wifi: { rtt: 20, mbps: 50, cpu: 1 },
  good4g: { rtt: 60, mbps: 12, cpu: 4 },
  slow4g: { rtt: 150, mbps: 1.6, cpu: 4 }, // Lighthouse mobile preset
  weak: { rtt: 400, mbps: 0.4, cpu: 4 }, // weak signal, e.g. on a platform
};

// ── server ──
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/geo+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
// One recording has one time: the clock of every page is the time of the first answer in the file, so the arrivals,
// the flights and the page agree. After that first recording nothing goes to an operator: an unknown path fails and is listed.
const recordedFile = path.join(cacheDir, 'api.json');
const fixtureFile = process.env.BENCH_RECORD_TO || recordedFile;
if (mode === 'record') { // a fresh recording: one short pass of every default mode, so a later run of any of them finds all its answers
  // The passes write a temporary file beside the recording; it replaces the good one only when every pass succeeded.
  const tmpFile = `${recordedFile}.tmp-${process.pid}`;
  fs.rmSync(tmpFile, { force: true });
  const passes = [['load', '--nets', 'wifi', '--reps', '1'], ['tasks', '--reps', '1'], ['render', '--reps', '1', '--only', 'baseline,browsing'], ['session'], ['session', '--cycles', '60']];
  const desktop = [['load', '--nets', 'wifi', '--reps', '1'], ['tasks', '--reps', '1'], ['render', '--reps', '1', '--only', 'baseline,browsing'], ['session']].map((a) => [...a, '--view', 'desktop']);
  try {
    for (const a of [...passes, ...desktop]) execFileSync(process.execPath, [import.meta.filename, ...a], { stdio: 'inherit', env: { ...process.env, BENCH_RECORD_TO: tmpFile } });
    fs.renameSync(tmpFile, recordedFile);
  } catch (e) { fs.rmSync(tmpFile, { force: true }); console.error(`Recording failed, ${recordedFile} is unchanged: ${e.message.split('\n')[0]}`); process.exit(1); }
  process.exit(0);
}
const tape = fs.existsSync(fixtureFile) ? JSON.parse(fs.readFileSync(fixtureFile, 'utf8')) : { recordedAt: null, answers: {} };
if (!recording && !tape.recordedAt) { console.error(`No recording in ${fixtureFile}: run \`npm run bench -- record\` first.`); process.exit(1); }
const sent = { operators: 0, telemetry: 0, missing: new Set(), failed: new Map() };
let gaveUp = 0; // measurements that guarded() dropped after both attempts
const rules = parseHeaders(fs.readFileSync(path.join(dist, '_headers'), 'utf8'));
const gz = new Map();

async function api(p, method) {
  if (method !== 'GET' || /telemetry|feedback/.test(p)) { sent.telemetry++; return { status: 200, type: 'application/json', body: Buffer.from('{}') }; }
  let a = tape.answers[p];
  if (!a && recording) {
    sent.operators++;
    tape.recordedAt ??= new Date().toISOString();
    try {
      const r = await fetch(`https://xarxa.net${p}`);
      if (!r.ok) throw new Error(`status ${r.status}`);
      a = tape.answers[p] = { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()).toString('base64') };
      sent.failed.delete(p); // a later poll of the same path worked
    } catch (e) { sent.failed.set(p, e.message); return { status: 502, type: 'application/json', body: Buffer.from('{}') }; }
    fs.writeFileSync(fixtureFile, JSON.stringify(tape));
  }
  if (!a) { sent.missing.add(p); return { status: 504, type: 'application/json', body: Buffer.from('{}') }; }
  await new Promise((ok) => setTimeout(ok, Number(arg('api-ms', 400)))); // the operator's own answer time
  return { ...a, body: Buffer.from(a.body, 'base64') };
}

// zoomOut reads the map object: the served map chunk hands it to the page. dist/ and the published build stay as they are.
let hooked = null;
if (zoomOut) {
  const name = fs.readdirSync(path.join(dist, 'assets')).find((n) => /^MapView-.*\.js$/.test(n));
  const parts = name ? fs.readFileSync(path.join(dist, 'assets', name), 'utf8').split(/new ([\w$]+)\(\{container:/) : [];
  if (parts.length !== 3) { console.error('zoomOut: `new X({container:` is not in the MapView chunk exactly once, so the map cannot be reached.'); process.exit(1); }
  hooked = { path: `/assets/${name}`, body: Buffer.from(`${parts[0]}window.__m=new ${parts[1]}({container:${parts[2]}`) };
}

// A path with no file gets index.html with status 200, as the hosting's single-page fallback does (wrangler.jsonc).
function file(p) {
  const f = path.join(dist, p === '/' ? 'index.html' : p);
  const real = f.startsWith(dist) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dist, 'index.html');
  return { body: fs.readFileSync(real), ext: path.extname(real) };
}

const key = path.join(tmp, 'key.pem'); const cert = path.join(tmp, 'cert.pem');
if (!fs.existsSync(cert)) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const server = http2.createSecureServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, async (req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  try {
    if (p.startsWith('/api/')) {
      const a = await api(req.url, req.method);
      res.writeHead(a.status, { 'content-type': a.type || 'application/json', 'cache-control': 'no-store' });
      return res.end(a.body);
    }
    const { body, ext } = hooked?.path === p ? { body: hooked.body, ext: '.js' } : file(p);
    const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
    const headers = { 'cache-control': cacheControlFor(rules, p), etag, 'content-type': types[ext] || 'application/octet-stream' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    if (/text|json|javascript|svg/.test(headers['content-type'])) {
      if (!gz.has(etag)) gz.set(etag, zlib.gzipSync(body));
      headers['content-encoding'] = 'gzip';
      res.writeHead(200, headers); return res.end(gz.get(etag));
    }
    res.writeHead(200, headers); res.end(body);
  } catch (e) { console.error(p, e.message); try { res.writeHead(502); res.end(); } catch { /* the page has gone */ } }
});
await new Promise((ok) => server.listen(0, ok));
const base = `https://localhost:${server.address().port}`;

// ── page probe: runs before the app ──
function probe(opt) {
  const P = (window.__b = { fcp: null, lcp: null, stations: null, vehicle: null, splashGone: null, draws: 0, lastDraw: 0, frames: [], long: 0, longMax: 0, loaf: [], errors: [] });
  window.addEventListener('error', (e) => P.errors.push(String(e.message)));
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.name === 'first-contentful-paint') P.fcp = e.startTime; })).observe({ type: 'paint', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { P.lcp = e.startTime; })).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { P.long += Math.max(0, e.duration - 50); P.longMax = Math.max(P.longMax, e.duration); })).observe({ type: 'longtask', buffered: true });
  for (const fn of ['drawElements', 'drawArrays']) {
    const real = WebGL2RenderingContext.prototype[fn];
    WebGL2RenderingContext.prototype[fn] = function (...a) { P.draws++; P.lastDraw = performance.now(); return real.apply(this, a); };
  }
  const seen = setInterval(() => {
    if (!P.stations && document.querySelector('.ml-station-marker-wrapper')) P.stations = performance.now();
    if (!P.vehicle && document.querySelector('.ml-vehicle-marker-inner')) P.vehicle = performance.now();
    if (!P.splashGone && document.querySelector('.maplibregl-canvas') && !document.querySelector('.welcome-screen, #initial-splash')) P.splashGone = performance.now();
  }, 20);
  setTimeout(() => clearInterval(seen), 60000);
  if (opt.dpr) Object.defineProperty(window, 'devicePixelRatio', { get: () => opt.dpr });
  if (opt.fpsCap) { // slows only the Vehicle loop (known by its use of renderState), not the map or gestures
    const raf = window.requestAnimationFrame.bind(window); let last = 0; P.capped = 0;
    window.requestAnimationFrame = (cb) => {
      if (!cb.toString().includes('renderState')) return raf(cb);
      return raf(function wait(t) { if (t - last >= 1000 / opt.fpsCap - 2) { last = t; P.capped++; cb(t); } else raf(wait); });
    };
  }
  if (opt.css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = opt.css; document.head.append(s); });
}

function playwright() {
  const req = createRequire(import.meta.url);
  const npx = path.join(os.homedir(), '.npm/_npx');
  for (const d of fs.readdirSync(npx)) { const p = path.join(npx, d, 'node_modules/playwright-core'); if (fs.existsSync(p)) return req(p); }
  throw new Error('Playwright not found: run `npx playwright --version` once');
}
const { chromium } = playwright();
let launcher; // Playwright starts an executable, so a small script puts taskpolicy in front of the browser
if (slowCores) { launcher = path.join(tmp, 'slow-chromium.sh'); fs.writeFileSync(launcher, `#!/bin/sh\nexec /usr/sbin/taskpolicy -b "${chromium.executablePath()}" "$@"\n`, { mode: 0o755 }); }
const browser = await chromium.launch({ ...(launcher ? { executablePath: launcher } : { channel: 'chromium' }), headless: true, args: [
  '--use-angle=metal', `--ignore-certificate-errors-spki-list=${spki}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost', '--enable-gpu'] });

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor(s.length / 2)] * 10) / 10 : null; };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] * 10) / 10 : null; };

const newContext = (more = {}) => browser.newContext({ locale: 'es-ES', ...(arg('view') === 'desktop' ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }), ...more });
// A browser call can hang for ever; a measurement that takes too long is thrown away and tried once more.
async function guarded(label, work, ms = 180000) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    let timer; const mine = new Set(); const before = new Set(browser.contexts());
    try { return await Promise.race([work(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('time limit')), ms); })]); }
    catch (e) { console.error(`${label}: ${e.message.split('\n')[0]} (attempt ${attempt})`); for (const c of browser.contexts()) if (!before.has(c)) mine.add(c); await Promise.race([Promise.all([...mine].map((c) => c.close().catch(() => {}))), sleep(3000)]); }
    finally { clearTimeout(timer); }
  }
  gaveUp++;
  return null;
}
const raw = (row) => { if (arg('out')) fs.appendFileSync(path.resolve(arg('out')).replace(/\.json$/, '.runs.jsonl'), JSON.stringify(row) + '\n'); };
const offsets = new WeakMap(); // one offset per browser context, so a second visit continues the clock and the first visit's stored entries stay in the past
const offsetOf = (context) => { if (!offsets.has(context)) offsets.set(context, new Date(tape.recordedAt).getTime() - Date.now()); return offsets.get(context); };
async function open(net, opt = {}, context = null) {
  context ??= await newContext();
  const page = await context.newPage();
  await page.addInitScript(probe, opt);
  if (process.argv.includes('--save-data')) await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true })); // the browser's data saver setting
  if (!recording) await page.addInitScript(shiftDate, offsetOf(context)); // the first page of a context starts at the recording time and the clock goes on from there
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const wire = { bytes: 0, requests: 0, quietSince: Date.now() };
  const alive = () => { wire.quietSince = Date.now(); }; // a worker's own requests never report their end here, so watch for traffic instead
  cdp.on('Network.dataReceived', alive);
  cdp.on('Network.loadingFinished', (e) => { wire.bytes += e.encodedDataLength; alive(); });
  cdp.on('Network.requestWillBeSent', () => { wire.requests++; alive(); });
  const n = NETS[net];
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: n.rtt, downloadThroughput: n.mbps * 125000, uploadThroughput: n.mbps * 62500 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(arg('cpu', slowCores ? 1 : n.cpu)) }); // on the slow cores the page needs no throttle of its own
  return { context, page, cdp, wire };
}

// Settled: station markers, no splash, and 1.5 s without a request or a WebGL draw (the map canvas only draws when something changed).
async function settle(page, wire) {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    await sleep(200);
    const ok = await page.evaluate(() => { const b = window.__b; return b && b.stations && b.splashGone && performance.now() - b.lastDraw > 1500; }).catch(() => false);
    if (ok && Date.now() - wire.quietSince > 1500) break;
  }
  return page.evaluate(() => { const b = window.__b; return { fcp: b.fcp, lcp: b.lcp, splashGone: b.splashGone, stations: b.stations, mapSettled: b.lastDraw, tbt: b.long, errors: b.errors.length }; });
}

// Pinch in from the start view to street level (about zoom 16) with a fixed gesture, then wait until the map has loaded and drawn.
// done: ms from the start of the gesture to the last map part or WebGL draw; after: done minus the end of the gesture; parts: map parts loaded.
async function streetZoom(page, cdp, wire) {
  let lastPart = 0, parts = 0; const onPart = (r) => { if (/\/basemap\/parts\//.test(r.url())) { lastPart = Date.now(); parts++; } };
  page.on('requestfinished', onPart);
  const p0 = await page.evaluate(() => performance.now()); const t0 = Date.now();
  await cdp.send('Input.synthesizePinchGesture', { x: 195, y: 260, scaleFactor: 10, relativeSpeed: 4000, gestureSourceType: 'touch' });
  const end = Date.now() - t0;
  let quiet = false;
  for (let i = 0; i < 300 && !quiet; i++) { await sleep(200); quiet = Date.now() - wire.quietSince > 1500 && await page.evaluate(() => performance.now() - window.__b.lastDraw > 1500); }
  page.off('requestfinished', onPart);
  if (!quiet) throw new Error('the map did not come to rest after the zoom');
  const lastDraw = await page.evaluate(() => window.__b.lastDraw);
  const done = Math.max(lastPart ? lastPart - t0 : 0, lastDraw - p0);
  return { done, after: done - end, parts };
}

// The core task: tap the Station nearest the middle of the map, then wait for the sheet and for the first live arrival in it.
async function tapStation(page) {
  const at = await page.evaluate(() => {
    const c = [...document.querySelectorAll('.ml-station-marker-wrapper')].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
    window.__tap = { down: null, sheet: null, rows: null };
    window.addEventListener('pointerdown', () => { window.__tap.down ??= performance.now(); }, true);
    const t = setInterval(() => {
      const T = window.__tap; const s = document.querySelector('.station-panel');
      if (s && !T.sheet) T.sheet = performance.now();
      if (s && /\d+\s*min/.test(s.textContent)) { T.rows = performance.now(); clearInterval(t); }
    }, 8);
    return c.sort((a, b) => Math.hypot(a.x - 195, a.y - 420) - Math.hypot(b.x - 195, b.y - 420))[0];
  });
  await (arg('view') === 'desktop' ? page.mouse.click(at.x, at.y) : page.touchscreen.tap(at.x, at.y));
  for (let i = 0; i < 150; i++) { await sleep(100); if (await page.evaluate(() => window.__tap.rows)) break; }
  return page.evaluate(() => { const T = window.__tap; return { tapToSheet: T.sheet - T.down, tapToArrivals: T.rows ? T.rows - T.down : null }; });
}

// One zoom out from street level to a city view; returns one entry per animation frame until the tiles are there.
async function zoomOutFrames(page, center) {
  return page.evaluate(async (center) => {
    const m = window.__m;
    m.jumpTo({ center, zoom: 15.5 });
    await new Promise((ok) => setTimeout(ok, 50));
    if (!(m.loaded() && m.areTilesLoaded())) await new Promise((ok) => m.once('idle', ok));
    await new Promise((ok) => setTimeout(ok, 400));
    // The Region Picture (#511) counts only while its layer draws it.
    const picture = () => {
      const layer = m.getLayersOrder().map((id) => m.getLayer(id)).find((l) => l.source === 'region-picture');
      const source = m.getSource('region-picture'); const z = m.getZoom();
      if (!layer || !source?.loaded() || z < (layer.minzoom ?? 0) || z >= (layer.maxzoom ?? 24) || m.getLayoutProperty(layer.id, 'visibility') === 'none') return null;
      const lng = source.coordinates.map((c) => c[0]); const lat = source.coordinates.map((c) => c[1]);
      return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)];
    };
    const tiles = () => { const tm = m.style.tileManagers.protomaps; return tm.getRenderableIds().map((id) => tm.getTileByID(id)).filter((t) => t?.hasData()).map(({ tileID: { canonical: c } }) => [c.z, c.x, c.y]); };
    const frames = []; const t0 = performance.now(); let prev = t0;
    m.easeTo({ zoom: 11, duration: 600, essential: true });
    for (;;) {
      await new Promise(requestAnimationFrame);
      const now = performance.now(); const b = m.getBounds();
      frames.push({ t: now - t0, dt: now - prev, view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], tiles: tiles(), picture: picture(), ready: !m.isMoving() && m.areTilesLoaded() });
      prev = now;
      if (frames.at(-1).ready && now - t0 > 1200) return frames;
      if (now - t0 > 15000) throw new Error('the tiles did not load after the zoom out');
    }
  }, center);
}

const rows = [];
if (mode === 'load') {
  const nets = arg('nets', Object.keys(NETS).join(',')).split(',');
  const got = {};
  for (let r = 0; r < reps; r++) for (const net of nets) {
    await guarded(`load ${net}`, async () => {
    const context = await newContext(); const pair = [];
    for (const visit of ['cold', 'warm']) { // warm: a new tab with the HTTP cache of the first visit, and its Arrival Memory
      const { page, wire } = await open(net, {}, context);
      const before = { ...wire };
      await page.goto(base, { waitUntil: 'commit' });
      const m = await settle(page, wire);
      const w = { ...wire }; // before the tap
      Object.assign(m, await tapStation(page));
      m.kB = (w.bytes - before.bytes) / 1000; m.requests = w.requests - before.requests;
      await page.close();
      pair.push([`${net}|${visit}`, m]);
    }
    await context.close();
    for (const [k, m] of pair) { (got[k] ??= []).push(m); raw({ k, ...m }); }
    });
  }
  for (const [k, runs] of Object.entries(got)) {
    const [net, visit] = k.split('|');
    rows.push({ net, visit, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, median(runs.map((x) => x[m]))])), mapSettledRange: `${q(runs.map((x) => x.mapSettled), 0)}-${q(runs.map((x) => x.mapSettled), 1)}`, tapRange: `${q(runs.map((x) => x.tapToArrivals), 0)}-${q(runs.map((x) => x.tapToArrivals), 1)}` });
  }
} else if (mode === 'render') {
  const RENDER = { baseline: {}, dpr2: { dpr: 2 }, 'dpr1.5': { dpr: 1.5 }, fps30: { fpsCap: 30 }, fps10: { fpsCap: 10 },
    noBlur: { css: '*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}' }, // Hidden only after the tap: hidden markers have no place on screen, so tapStation would hit the corner of the map.
    noStops: { lateCss: '.maplibregl-marker:not(:has(.ml-vehicle-marker-inner)){display:none!important}' },
    noBusStops: { lateCss: '.emt-stop-marker{display:none!important}' }, noMetroStations: { lateCss: '.ml-station-marker-wrapper{display:none!important}' },
    browsing: { noTap: true }, browsingNoStops: { noTap: true, lateCss: '.maplibregl-marker{display:none!important}' },
    street: { noTap: true, street: true }, // zoomed in to street level before the measures; not in `record` (it passes its own --only)
    noPulse: { css: '*,*::before,*::after{animation:none!important}' } };
  const got = {};
  for (let r = 0; r < reps; r++) for (const [name, opt] of Object.entries(RENDER).filter(([n]) => !arg('only') || arg('only').split(',').includes(n))) await guarded(`render ${name}`, async () => {
    const { context, page, cdp, wire } = await open('good4g', opt);
    await cdp.send('Performance.enable');
    await page.goto(base, { waitUntil: 'commit' });
    await settle(page, wire);
    if (opt.street) { await streetZoom(page, cdp, wire); if (process.argv.includes('--shot')) await page.screenshot({ path: path.join(tmp, 'street.png') }); }
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const frames = (ms) => page.evaluate((d) => new Promise((ok) => { const t = []; const s = performance.now(); const f = (x) => { t.push(x); if (x - s < d) requestAnimationFrame(f); else ok(t); }; requestAnimationFrame(f); }), ms);
    const a = await metrics(); await sleep(8000); const b = await metrics();
    const busy = (x, y, k) => ((y[k] - x[k]) / (y.Timestamp - x.Timestamp)) * 100;
    if (!opt.noTap) await tapStation(page);
    if (opt.lateCss) await page.addStyleTag({ content: opt.lateCss });
    await sleep(2500); // now with a Station selected: sheet open, trains gliding
    const a2 = await metrics(); await sleep(8000); const b2 = await metrics();
    const idle = { idleBusyPct: busy(a, b, 'TaskDuration'), idleScriptPct: busy(a, b, 'ScriptDuration'), idleStylePct: busy(a, b, 'RecalcStyleDuration') + busy(a, b, 'LayoutDuration') };
    Object.assign(idle, { selBusyPct: busy(a2, b2, 'TaskDuration'), selScriptPct: busy(a2, b2, 'ScriptDuration'), selStylePct: busy(a2, b2, 'RecalcStyleDuration') + busy(a2, b2, 'LayoutDuration'), trains: await page.evaluate(() => document.querySelectorAll('.ml-vehicle-marker-inner').length) });
    const pan = (async () => { for (let i = 0; i < 4; i++) await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 260, xDistance: i % 2 ? 180 : -180, yDistance: i % 2 ? 120 : -120, speed: 600, gestureSourceType: 'touch' }); })();
    const c = await metrics(); const t = await frames(2000); await pan; const d = await metrics();
    const gaps = t.slice(1).map((x, i) => x - t[i]);
    const zoom = cdp.send('Input.synthesizePinchGesture', { x: 195, y: 260, scaleFactor: 0.4, relativeSpeed: 400, gestureSourceType: 'touch' }).catch(() => null);
    const z = await frames(2000); await zoom;
    const zg = z.slice(1).map((x, i) => x - z[i]);
    const heap = (await metrics()).JSHeapUsedSize / 1e6;
    // The pause after a drag: the main thread right after the finger lifts, when `moveend` runs. The pinch above zoomed out
    // past the bus stops, so zoom in again first. Then drag in one direction, each time followed by 1.5 s of frames.
    await cdp.send('Input.synthesizePinchGesture', { x: 195, y: 260, scaleFactor: 2.5, relativeSpeed: 400, gestureSourceType: 'touch' }).catch(() => null);
    await sleep(1500);
    // Counts distinct elements: a marker moved inside the DOM is not a new one.
    await page.evaluate(() => {
      const seen = new Set(document.querySelectorAll('.emt-stop-marker'));
      const count = (window.__stopEls = { added: 0, seen });
      const note = (el) => { if (!seen.has(el)) { seen.add(el); count.added++; } };
      window.__stopObs = new MutationObserver((list) => {
        for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches('.emt-stop-marker')) note(n);
      });
      window.__stopObs.observe(document.body, { childList: true, subtree: true });
    });
    const DRAGS = 3; const afterDrag = [];
    for (let i = 0; i < DRAGS; i++) {
      await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 260, xDistance: -140, yDistance: -90, speed: 600, gestureSourceType: 'touch' });
      const e = await metrics(); const f = await frames(1500); const g = await metrics();
      afterDrag.push({ gap: Math.max(...f.slice(1).map((x, k) => x - f[k])), busyMs: (g.TaskDuration - e.TaskDuration) * 1000 });
    }
    const els = await page.evaluate(() => { window.__stopObs.disconnect(); const c = window.__stopEls; return { added: c.added, removed: [...c.seen].filter((e) => !e.isConnected).length }; });
    const pause = { pauseMaxGap: Math.max(...afterDrag.map((x) => x.gap)), pauseBusyMs: afterDrag.reduce((a, x) => a + x.busyMs, 0) / DRAGS, stopsAddedPerDrag: els.added / DRAGS, stopsRemovedPerDrag: els.removed / DRAGS };
    ((got[name] ??= [])).push({ ...idle, panBusyPct: busy(c, d, 'TaskDuration'), panMax: Math.max(...gaps), panP50: q(gaps, 0.5), panP95: q(gaps, 0.95), panLate: gaps.filter((g) => g > 34).length, zoomP50: q(zg, 0.5), zoomP95: q(zg, 0.95), zoomLate: zg.filter((g) => g > 34).length, ...pause, heapMB: heap, cappedFrames: await page.evaluate(() => window.__b.capped ?? null), markers: await page.evaluate(() => document.querySelectorAll('.maplibregl-marker').length) });
    raw({ name, ...got[name].at(-1) });
    await context.close();
  }, 90000);
  for (const [name, runs] of Object.entries(got)) rows.push({ variant: name, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, median(runs.map((x) => x[m]))])) });
} else if (mode === 'tasks') {
  // Each task starts on a settled map. `first` is the first visible reaction, `done` the answer the person came for.
  let openSearch, routePrepare;
  // Tap the Station nearest the middle, wait for its arrivals; returns its name. The request log (--log-requests) is for checking what overlaps what.
  const reqLog = []; let logStart = 0;
  const logMark = (what) => { if (process.argv.includes('--log-requests')) reqLog.push(`${Date.now() - logStart} ms ---- ${what}`); };
  const openStationAndWait = async (p) => {
    if (process.argv.includes('--log-requests')) {
      logStart = Date.now(); reqLog.length = 0;
      const path = (r) => r.url().replace(base, '').split('?')[0].slice(0, 70);
      p.on('request', (r) => reqLog.push(`${Date.now() - logStart} ms start  ${path(r)}`));
      p.on('requestfinished', (r) => reqLog.push(`${Date.now() - logStart} ms done   ${path(r)}`));
    }
    const t = await tapStation(p);
    if (t.tapToArrivals === null) throw new Error('Station A has no arrivals');
    logMark('arrivals of A shown');
    return { name: await p.locator('.station-panel h2').first().textContent() };
  };
  const TASKS = {
    metroStation: { act: null },
    // Adif is unreachable in the bench, so this is the board when the operator stays silent (scheduled rows after ADIF_PATIENCE_MS, 1 s).
    renfeNord: { act: (p) => p.click('.quick-btn >> nth=1'), first: '.station-panel', done: ['.station-panel', '\\d{1,2}:\\d{2}|\\d+\\s*min'] },
    flights: { act: (p) => p.click('.quick-btn >> nth=0'), first: '.station-panel', done: ['.station-panel', '[A-Z]{2,3}\\s?\\d{2,4}'] },
    // `search` counts from the first key, and typing itself takes 480 ms.
    search: { prepare: openSearch = async (p) => { if (!await p.locator('[role=combobox]').isVisible().catch(() => false)) await p.locator('button:has(svg.lucide-search)').first().click(); await p.locator('[role=combobox]').focus(); await sleep(700); }, act: (p) => p.keyboard.type('colon', { delay: 120 }), first: '[role=option]', done: ['[role=listbox]', 'Mercat de Col'] },
    // route: planned at once, 2.5 s after the Station opened (the older numbers). routeWarm (#363): the same, but the Station stays open
    // `--warm` ms more (default 8000), so data loaded in the background is there; longMs is the longest task while it waited, blockMs the time over 50 ms of all its long tasks.
    route: { geo: true, prepare: routePrepare = async (p, wait = 0) => { if (process.argv.includes('--locate')) { await p.click('.locate-button'); await p.waitForSelector('.locate-button .spin', { state: 'detached' }); await sleep(1500); } await openSearch(p); await p.keyboard.type('aeroport'); await sleep(900); await p.locator('[role=option]').first().click(); await p.evaluate(() => { window.__b.longMax = 0; window.__b.long = 0; }); await sleep(2500 + wait); return await p.evaluate(() => ({ longMs: window.__b.longMax, blockMs: window.__b.long })); }, act: (p) => p.click('[data-testid=get-me-here]'), first: '[data-testid=journey-ui]', done: ['[data-testid=journey-row]', '.'] },
    routeWarm: { geo: true, prepare: (p) => routePrepare(p, Number(arg('warm', 8000))), act: (p) => p.click('[data-testid=get-me-here]'), first: '[data-testid=journey-ui]', done: ['[data-testid=journey-row]', '.'] },
    // #363, not in the default tasks (so `record` and the speed gate leave them out): the background load starts when the arrivals of Station A show.
    // secondStation: `--gap` ms after that a second Station B is tapped; the time is to B's own arrivals (the name in the sheet is not A's). panAfterStation: the map is dragged then, and the time is until it has drawn.
    secondStation: { optIn: true, run: async (p, wire) => {
      const a = await openStationAndWait(p);
      await sleep(Number(arg('gap', 1000)));
      const b = await p.evaluate(([nameA, skip]) => {
        const sheetTop = document.querySelector('.station-panel').getBoundingClientRect().top;
        const c = [...document.querySelectorAll('.ml-station-marker-wrapper')].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })).filter((r) => r.y > 60 && r.y < sheetTop - 30 && r.x > 20 && r.x < 370);
        c.sort((m, n) => Math.hypot(m.x - 195, m.y - 250) - Math.hypot(n.x - 195, n.y - 250));
        const T = (window.__second = { down: null, rows: null, name: null });
        window.addEventListener('pointerdown', () => { T.down ??= performance.now(); }, true);
        const t = setInterval(() => { const s = document.querySelector('.station-panel'); const n = s?.querySelector('h2')?.textContent; if (T.down && n && n !== nameA && /\d+\s*min/.test(s.textContent)) { T.rows = performance.now(); T.name = n; clearInterval(t); } }, 8);
        return c[skip];
      }, [a.name, Number(arg('second', 1))]);
      const missing = sent.missing.size;
      logMark('tap B');
      const tapped = Date.now(); let live = null; // the first Station answer that comes back after the tap, the live one for B
      p.on('requestfinished', (r) => { if (live === null && /horarios-prevision-3\//.test(r.url())) live = Date.now() - tapped; });
      await p.touchscreen.tap(b.x, b.y);
      for (let i = 0; i < 150 && !await p.evaluate(() => window.__second.rows); i++) await sleep(100);
      const r = await p.evaluate(() => { const T = window.__second; return { name: T.name, ms: T.rows && T.rows - T.down }; });
      if (r.ms === null || sent.missing.size > missing) throw new Error(`Station B has no answer in the recording (${r.name})`);
      for (let i = 0; i < 100 && live === null; i++) await sleep(100);
      console.log('B:', r.name); return { done: r.ms, live };
    } },
    streetZoom: { optIn: true, run: async (p, wire, cdp) => {
      const z = await streetZoom(p, cdp, wire);
      if (!z.parts) throw new Error('the zoom loaded no map parts');
      return z;
    } },
    zoomOut: { optIn: true, run: async (p) => {
      const places = [];
      for (const center of [[-0.62, 39.62], [-0.45, 39.17], [-0.75, 39.35], [-0.3, 39.75]]) {
        const frames = await zoomOutFrames(p, center);
        places.push({ place: center.join(' '), ...zoomSummary(frames), done: Math.round(frames.findLast((f, i) => f.ready && !frames[i - 1]?.ready).t) });
      }
      console.table(places);
      const mid = (k) => { const s = places.map((x) => x[k]).sort((a, b) => a - b); return (s[1] + s[2]) / 2; }; // four places: the mean of the middle two
      return { ...Object.fromEntries(['emptyMs', 'emptyPct', 'roughMs', 'late', 'done'].map((k) => [k, mid(k)])), slowCores };
    } },
    // The map draws in a worker the probe cannot see, so `done` is from the start of the drags to the last map part (/basemap/parts) that arrived; `parts` counts them.
    panAfterStation: { optIn: true, run: async (p, wire) => {
      await openStationAndWait(p);
      await sleep(Number(arg('gap', 1000)));
      let last = 0, parts = 0; p.on('requestfinished', (r) => { if (/\/basemap\/parts\//.test(r.url())) { last = Date.now(); parts++; } });
      logMark('pan'); const t0 = Date.now();
      for (let i = 0; i < Number(arg('pans', 12)); i++) { await p.mouse.move(60, 200); await p.mouse.down(); await p.mouse.move(340, 200, { steps: 12 }); await p.mouse.up(); }
      while (Date.now() - t0 < 60000) { await sleep(200); if (Date.now() - wire.quietSince > 1500) break; }
      if (!parts) throw new Error('the pan loaded no map parts');
      return { done: last - t0, parts };
    } },
  };
  const got = {};
  const chosen = arg('only', Object.keys(TASKS).filter((n) => !TASKS[n].optIn).join(',')).split(',');
  for (let r = 0; r < reps; r++) for (const net of arg('nets', 'good4g').split(',')) for (const name of chosen) await guarded(`task ${name}`, async () => {
    const task = TASKS[name];
    const context = await newContext(task.geo ? { geolocation: { latitude: 39.4745, longitude: -0.3585 }, permissions: ['geolocation'] } : {});
    const { page, wire, cdp } = await open(net, {}, context);
    await page.goto(base, { waitUntil: 'commit' });
    await settle(page, wire);
    const prepared = task.prepare ? await task.prepare(page) : null;
    const before = wire.bytes;
    await page.evaluate(() => { window.__inp = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.interactionId) window.__inp = Math.max(window.__inp, e.duration); })).observe({ type: 'event', durationThreshold: 16 }); });
    let m;
    if (task.run) { m = await task.run(page, wire, cdp); if (process.argv.includes('--log-requests')) { await sleep(4000); console.log(reqLog.join('\n')); } } else if (!task.act) { const t = await tapStation(page); m = { first: t.tapToSheet, done: t.tapToArrivals }; } else {
      await page.evaluate(([first, [box, text]]) => {
        const T = (window.__task = { down: null, first: null, done: null });
        for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { T.down ??= performance.now(); }, true);
        const t = setInterval(() => {
          if (T.down == null) return;
          if (!T.first && document.querySelector(first)) T.first = performance.now();
          if (new RegExp(text).test(document.querySelector(box)?.textContent ?? '')) { T.done = performance.now(); clearInterval(t); }
        }, 8);
      }, [task.first, task.done]);
      await task.act(page);
      for (let i = 0; i < 300 && !await page.evaluate(() => window.__task.done); i++) await sleep(100);
      m = await page.evaluate(() => { const T = window.__task; return { first: T.first && T.first - T.down, done: T.done && T.done - T.down }; });
    }
    await sleep(500);
    if (name === 'routeWarm') Object.assign(m, prepared);
    m.inp = await page.evaluate(() => window.__inp); m.kB = (wire.bytes - before) / 1000;
    if (process.argv.includes('--shot')) await page.screenshot({ path: path.join(tmp, `task-${name}.png`) });
    (got[`${net}|${name}`] ??= []).push(m); raw({ k: `${net}|${name}`, ...m });
    await context.close();
  }, 120000);
  for (const [k, runs] of Object.entries(got)) { const [net, task] = k.split('|'); rows.push({ net, task, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, typeof runs[0][m] === 'boolean' ? runs[0][m] : median(runs.map((x) => x[m]))])), doneRange: `${q(runs.map((x) => x.done), 0)}-${q(runs.map((x) => x.done), 1)}` }); }
} else if (mode === 'session') {
  const cycles = Number(arg('cycles', 40));
  const { page, cdp, wire } = await open('wifi');
  await cdp.send('Performance.enable');
  await page.goto(base, { waitUntil: 'commit' });
  await settle(page, wire);
  const sample = async (cycle) => { await sleep(1500); await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); rows.push({ cycle, heapMB: Math.round(m.JSHeapUsedSize / 1e4) / 100, nodes: m.Nodes, listeners: m.JSEventListeners }); };
  await sample(0);
  for (let i = 1; i <= cycles; i++) {
    const at = await page.evaluate((n) => { const c = [...document.querySelectorAll('.ml-station-marker-wrapper')].map((e) => e.getBoundingClientRect()).filter((r) => r.x > 20 && r.x < 360 && r.y > 130 && r.y < 640); const r = c[n % c.length]; return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
    if (at) await (arg('view') === 'desktop' ? page.mouse.click(at.x, at.y) : page.touchscreen.tap(at.x, at.y));
    await sleep(900);
    await page.locator('.station-panel-close').first().click({ timeout: 2000 }).catch(() => {});
    await sleep(600);
    if (i % 10 === 0) await sample(i);
  }
}
console.table(rows);
console.log(`sent to operators: ${sent.operators}, telemetry and feedback swallowed here: ${sent.telemetry}${recording ? '' : `, clock: ${tape.recordedAt}`}`);
if (sent.failed.size) console.error(`THE OPERATORS FAILED, nothing recorded from:\n${[...sent.failed].map(([p, why]) => `${p} (${why})`).join('\n')}`);
if (gaveUp) console.error(`${gaveUp} measurement(s) gave up after two attempts: the numbers above are incomplete.`);
if (!rows.length) console.error('No measurements.');
const unanswered = recording && rows.some((r) => r.done === null || r.tapToArrivals === null); // such a recording must not replace a good one
if (unanswered) console.error('A task never found its answer.');
if (sent.missing.size) console.error(`NOT IN THE RECORDING (answered 504; run \`npm run bench -- record\`):\n${[...sent.missing].join('\n')}`);
if (arg('out')) fs.writeFileSync(path.resolve(arg('out')), JSON.stringify({ at: new Date().toISOString(), machine: `${os.cpus()[0].model}, ${process.platform}`, reps, view: arg('view', 'phone'), cpu: arg('cpu', 'per net'), apiMs: Number(arg('api-ms', 400)), nets: NETS, rows }, null, 1));
await Promise.race([browser.close(), sleep(5000)]); server.close(); server.closeAllConnections?.(); process.exit(sent.missing.size ? 2 : sent.failed.size || gaveUp || unanswered || !rows.length ? 1 : 0);
