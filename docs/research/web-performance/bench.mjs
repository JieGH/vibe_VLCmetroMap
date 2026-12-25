// Lab bench for docs/research/web-performance.md: serves dist/ over HTTP/2 like Cloudflare does, changes ONE setting per
// variant, and times the app under fixed network and CPU conditions. Operator APIs are read once from the live site and
// then replayed from a file, so a run puts no load on FGV; telemetry is never forwarded, so it adds no Usage Log rows.
//
//   npm run build && node docs/research/web-performance/bench.mjs load   [--reps 5] [--only a,b] [--nets slow4g,...] [--out f.json]
//   node docs/research/web-performance/bench.mjs render [--reps 3] [--cpu 12] [--out f.json]
//   node docs/research/web-performance/bench.mjs tasks  [--reps 5] [--nets good4g] [--cpu 12]   the main things people do
//   node docs/research/web-performance/bench.mjs session [--cycles 40]                          memory after long use
// Common: --view phone|desktop, --api-ms 400 (how long an operator takes to answer; FGV's median through our proxy).
//
// Needs Playwright in the npx cache (run `npx playwright --version` once), as scripts/measure_latency.cjs does.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http2 from 'node:http2';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '../../..');
const dist = path.join(root, 'dist');
const tmp = path.join(os.tmpdir(), 'xarxa-perf-bench');
fs.mkdirSync(tmp, { recursive: true });
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const mode = process.argv[2];
const reps = Number(arg('reps', mode === 'render' ? 3 : 5));

// ── conditions ──
const NETS = {
  wifi: { rtt: 20, mbps: 50, cpu: 1 },
  good4g: { rtt: 60, mbps: 12, cpu: 4 },
  slow4g: { rtt: 150, mbps: 1.6, cpu: 4 }, // Lighthouse mobile preset
  weak: { rtt: 400, mbps: 0.4, cpu: 4 }, // weak signal, e.g. on a platform
};

// ── variants: each changes one thing on the server ──
const LONG = 'public, max-age=31536000, immutable';
const mapChunk = fs.readdirSync(path.join(dist, 'assets')).filter((f) => /^MapView-.*\.js$/.test(f)).sort((a, b) => fs.statSync(path.join(dist, 'assets', b)).size - fs.statSync(path.join(dist, 'assets', a)).size)[0];
const LOAD_VARIANTS = {
  baseline: {},
  longCache: { cache: (p) => /^\/(basemap|vendor|fonts)\//.test(p) && LONG },
  preloadMap: { html: (h) => h.replace('</head>', `<link rel="modulepreload" crossorigin href="/assets/${mapChunk}"></head>`) },
  noBasemapPreload: { html: (h) => h.replace(/<link rel="preload" href="\/basemap[^>]*>/g, '') },
  parts256: { partKiB: 256 },
  parts128: { partKiB: 128 },
  parts64: { partKiB: 64 },
};
LOAD_VARIANTS.lateSmall = { ...LOAD_VARIANTS.noBasemapPreload, partKiB: 64 };
LOAD_VARIANTS.lateSmallMap = { partKiB: 64, html: (h) => LOAD_VARIANTS.preloadMap.html(LOAD_VARIANTS.noBasemapPreload.html(h)) };
LOAD_VARIANTS.planned = { ...LOAD_VARIANTS.lateSmallMap, ...LOAD_VARIANTS.longCache }; // what ticket #357 would ship
LOAD_VARIANTS.combined = { ...LOAD_VARIANTS.longCache, ...LOAD_VARIANTS.preloadMap, partKiB: 64 };

// ── server ──
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/geo+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const fixtureFile = path.join(tmp, 'api.json');
const fixtures = fs.existsSync(fixtureFile) ? JSON.parse(fs.readFileSync(fixtureFile, 'utf8')) : {};
const archive = fs.readFileSync(path.join(dist, 'basemap/valencia.pmtiles'));
let variant = {};
const gz = new Map();

async function api(p, method) {
  if (method !== 'GET' || /telemetry|feedback/.test(p)) return { status: 200, type: 'application/json', body: Buffer.from('{}') };
  if (!fixtures[p]) {
    const r = await fetch(`https://xarxa.net${p}`);
    fixtures[p] = { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()).toString('base64') };
    fs.writeFileSync(fixtureFile, JSON.stringify(fixtures));
  }
  await new Promise((ok) => setTimeout(ok, Number(arg('api-ms', 400)))); // the operator's own answer time
  return { ...fixtures[p], body: Buffer.from(fixtures[p].body, 'base64') };
}

function file(p) {
  const kib = variant.partKiB;
  if (kib && p === '/basemap/valencia.pmtiles.json') return Buffer.from(JSON.stringify({ size: archive.length, chunkSize: kib * 1024, parts: Math.ceil(archive.length / (kib * 1024)) }));
  const m = kib && /^\/basemap\/valencia\.pmtiles\.p(\d+)$/.exec(p);
  if (m) return archive.subarray(m[1] * kib * 1024, (Number(m[1]) + 1) * kib * 1024);
  const f = path.join(dist, p === '/' ? 'index.html' : p);
  if (!f.startsWith(dist) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return null;
  const body = fs.readFileSync(f);
  return p === '/' && variant.html ? Buffer.from(variant.html(body.toString())) : body;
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
    const body = file(p);
    if (!body) { res.writeHead(404); return res.end(); }
    const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
    const cache = variant.cache?.(p) || (p === '/' ? 'no-cache' : p.startsWith('/assets/') ? LONG : 'public, max-age=0, must-revalidate');
    const headers = { 'cache-control': cache, etag, 'content-type': types[path.extname(p === '/' ? '.html' : p)] || (p === '/' ? 'text/html' : 'application/octet-stream') };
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
  const P = (window.__b = { fcp: null, lcp: null, stations: null, vehicle: null, splashGone: null, draws: 0, lastDraw: 0, frames: [], long: 0, loaf: [], errors: [] });
  window.addEventListener('error', (e) => P.errors.push(String(e.message)));
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.name === 'first-contentful-paint') P.fcp = e.startTime; })).observe({ type: 'paint', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { P.lcp = e.startTime; })).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { P.long += Math.max(0, e.duration - 50); })).observe({ type: 'longtask', buffered: true });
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
const browser = await playwright().chromium.launch({ channel: 'chromium', headless: true, args: [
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
  return null;
}
const raw = (row) => { if (arg('out')) fs.appendFileSync(path.resolve(arg('out')).replace(/\.json$/, '.runs.jsonl'), JSON.stringify(row) + '\n'); };
async function open(net, opt = {}, context = null) {
  context ??= await newContext();
  const page = await context.newPage();
  await page.addInitScript(probe, opt);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const wire = { bytes: 0, requests: 0, quietSince: Date.now() };
  const alive = () => { wire.quietSince = Date.now(); }; // a worker's own requests never report their end here, so watch for traffic instead
  cdp.on('Network.dataReceived', alive);
  cdp.on('Network.loadingFinished', (e) => { wire.bytes += e.encodedDataLength; alive(); });
  cdp.on('Network.requestWillBeSent', () => { wire.requests++; alive(); });
  const n = NETS[net];
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: n.rtt, downloadThroughput: n.mbps * 125000, uploadThroughput: n.mbps * 62500 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(arg('cpu', n.cpu)) });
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

const rows = [];
if (mode === 'load') {
  const names = (arg('only', Object.keys(LOAD_VARIANTS).join(','))).split(',');
  const nets = arg('nets', Object.keys(NETS).join(',')).split(',');
  const got = {};
  for (let r = 0; r < reps; r++) for (const net of nets) for (const name of names) { // interleaved, so drift hits all variants alike
    variant = LOAD_VARIANTS[name];
    await guarded(`${net} ${name}`, async () => {
    const context = await newContext(); const pair = [];
    for (const visit of ['cold', 'warm']) { // warm: a new tab with the HTTP cache of the first visit, but no Arrival Memory
      const { page, wire } = await open(net, {}, context);
      const before = { ...wire };
      await page.goto(base, { waitUntil: 'commit' });
      const m = await settle(page, wire);
      const w = { ...wire }; // before the tap
      Object.assign(m, await tapStation(page));
      m.kB = (w.bytes - before.bytes) / 1000; m.requests = w.requests - before.requests;
      await page.close();
      pair.push([`${net}|${visit}|${name}`, m]);
    }
    await context.close();
    for (const [k, m] of pair) { (got[k] ??= []).push(m); raw({ k, ...m }); }
    });
  }
  for (const [k, runs] of Object.entries(got)) {
    const [net, visit, name] = k.split('|');
    rows.push({ net, visit, variant: name, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, median(runs.map((x) => x[m]))])), mapSettledRange: `${q(runs.map((x) => x.mapSettled), 0)}-${q(runs.map((x) => x.mapSettled), 1)}`, tapRange: `${q(runs.map((x) => x.tapToArrivals), 0)}-${q(runs.map((x) => x.tapToArrivals), 1)}` });
  }
} else if (mode === 'render') {
  const RENDER = { baseline: {}, dpr2: { dpr: 2 }, 'dpr1.5': { dpr: 1.5 }, fps30: { fpsCap: 30 }, fps10: { fpsCap: 10 },
    noBlur: { css: '*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}' }, // Hidden only after the tap: hidden markers have no place on screen, so tapStation would hit the corner of the map.
    noStops: { lateCss: '.maplibregl-marker:not(:has(.ml-vehicle-marker-inner)){display:none!important}' },
    noBusStops: { lateCss: '.emt-stop-marker{display:none!important}' }, noMetroStations: { lateCss: '.ml-station-marker-wrapper{display:none!important}' },
    browsing: { noTap: true }, browsingNoStops: { noTap: true, lateCss: '.maplibregl-marker{display:none!important}' },
    noPulse: { css: '*,*::before,*::after{animation:none!important}' } };
  const got = {};
  for (let r = 0; r < reps; r++) for (const [name, opt] of Object.entries(RENDER).filter(([n]) => !arg('only') || arg('only').split(',').includes(n))) await guarded(`render ${name}`, async () => {
    const { context, page, cdp, wire } = await open('good4g', opt);
    await cdp.send('Performance.enable');
    await page.goto(base, { waitUntil: 'commit' });
    await settle(page, wire);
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
    ((got[name] ??= [])).push({ ...idle, panBusyPct: busy(c, d, 'TaskDuration'), panP50: q(gaps, 0.5), panP95: q(gaps, 0.95), panLate: gaps.filter((g) => g > 34).length, zoomP50: q(zg, 0.5), zoomP95: q(zg, 0.95), zoomLate: zg.filter((g) => g > 34).length, heapMB: heap, cappedFrames: await page.evaluate(() => window.__b.capped ?? null), markers: await page.evaluate(() => document.querySelectorAll('.maplibregl-marker').length) });
    raw({ name, ...got[name].at(-1) });
    await context.close();
  }, 90000);
  for (const [name, runs] of Object.entries(got)) rows.push({ variant: name, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, median(runs.map((x) => x[m]))])) });
} else if (mode === 'tasks') {
  // Each task starts on a settled map. `first` is the first visible reaction, `done` the answer the person came for.
  let openSearch;
  const TASKS = {
    metroStation: { act: null },
    // Adif is unreachable in the bench, so this is the board when the operator stays silent (ADIF_WAIT_MS is 4 s).
    renfeNord: { act: (p) => p.click('.quick-btn >> nth=1'), first: '.station-panel', done: ['.station-panel', '\\d{1,2}:\\d{2}|\\d+\\s*min'] },
    flights: { act: (p) => p.click('.quick-btn >> nth=0'), first: '.station-panel', done: ['.station-panel', '[A-Z]{2,3}\\s?\\d{2,4}'] },
    // `search` counts from the first key, and typing itself takes 480 ms.
    search: { prepare: openSearch = async (p) => { if (!await p.locator('[role=combobox]').isVisible().catch(() => false)) await p.locator('button:has(svg.lucide-search)').first().click(); await p.locator('[role=combobox]').focus(); await sleep(700); }, act: (p) => p.keyboard.type('colon', { delay: 120 }), first: '[role=option]', done: ['[role=listbox]', 'Mercat de Col'] },
    route: { geo: true, prepare: async (p) => { await openSearch(p); await p.keyboard.type('aeroport'); await sleep(900); await p.locator('[role=option]').first().click(); await sleep(2500); }, act: (p) => p.click('[data-testid=get-me-here]'), first: '[data-testid=journey-ui]', done: ['[data-testid=journey-row]', '.'] },
  };
  const got = {};
  const chosen = arg('only', Object.keys(TASKS).join(',')).split(',');
  for (let r = 0; r < reps; r++) for (const net of arg('nets', 'good4g').split(',')) for (const name of chosen) await guarded(`task ${name}`, async () => {
    const task = TASKS[name];
    const context = await newContext(task.geo ? { geolocation: { latitude: 39.4745, longitude: -0.3585 }, permissions: ['geolocation'] } : {});
    const { page, wire } = await open(net, {}, context);
    await page.goto(base, { waitUntil: 'commit' });
    await settle(page, wire);
    if (task.prepare) await task.prepare(page);
    const before = wire.bytes;
    await page.evaluate(() => { window.__inp = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.interactionId) window.__inp = Math.max(window.__inp, e.duration); })).observe({ type: 'event', durationThreshold: 16 }); });
    let m;
    if (!task.act) { const t = await tapStation(page); m = { first: t.tapToSheet, done: t.tapToArrivals }; } else {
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
    m.inp = await page.evaluate(() => window.__inp); m.kB = (wire.bytes - before) / 1000;
    if (process.argv.includes('--shot')) await page.screenshot({ path: path.join(tmp, `task-${name}.png`) });
    (got[`${net}|${name}`] ??= []).push(m); raw({ k: `${net}|${name}`, ...m });
    await context.close();
  }, 120000);
  for (const [k, runs] of Object.entries(got)) { const [net, task] = k.split('|'); rows.push({ net, task, n: runs.length, ...Object.fromEntries(Object.keys(runs[0]).map((m) => [m, median(runs.map((x) => x[m]))])), doneRange: `${q(runs.map((x) => x.done), 0)}-${q(runs.map((x) => x.done), 1)}` }); }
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
} else console.error('usage: bench.mjs load|render|tasks|session');
console.table(rows);
if (arg('out')) fs.writeFileSync(path.resolve(arg('out')), JSON.stringify({ at: new Date().toISOString(), machine: `${os.cpus()[0].model}, ${process.platform}`, reps, view: arg('view', 'phone'), cpu: arg('cpu', 'per net'), apiMs: Number(arg('api-ms', 400)), nets: NETS, rows }, null, 1));
await Promise.race([browser.close(), sleep(5000)]); server.close(); server.closeAllConnections?.(); process.exit(0);
