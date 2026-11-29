// PROTOTYPE, throwaway: how a planned route reveals itself on the map. Real planner, real shapes, real map layers.
// Variant A (Comet, the chosen one) lives in routeReveal.js (drawing), revealFlow.js (sequencing), revealMath.js (maths).
// B, C, D and Today (0) are kept here for comparison, unchanged.
//
// Run:  cd <repo> && npx vite --port 5199 --host 127.0.0.1   then open
//       http://127.0.0.1:5199/prototype/route-reveal.html?variant=A&journey=1   (needs public/basemap)
// Test: npx vitest run --config prototype/vitest.proto.config.js     (files are *.proto.js: the app's `npm test` ignores them)
// Decided values: reveal 300 ms (Duration slider), camera zoom 150 ms (Zoom slider), shape wait max 600 ms after the zoom,
//   late-leg cross-fade and canvas fade 150 ms, DPR cap 2, canvas only while animating. Keys: arrows = variant, space = replay.
// Stress menu: the "Stress" button opens scenario buttons (gesture, theme flip, slow / failed shapes, rapid switch, live tick, CPU block).
// Query: variant, journey (1-5), theme, dur, zoom, load, rm=1 (reduced motion), ui=min|none, freeze=0..1|end (B, C, D, Today).
import { Map as MapLibreMap, addProtocol, setWorkerUrl, LngLatBounds } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/index.css';
import { buildVectorLabels, buildVectorNoLabels } from '../src/utils/mapStyle';
import { probeOfflineBasemap, getBasemapArchive, getBasemapDir } from '../src/utils/basemapProbe';
import { fitBoundsOptions } from '../src/utils/mapCamera';
import { planJourney } from '../src/services/journeyPlanner/index.js';
import { buildJourneyOverlay, resolveLegShape, legCoords } from '../src/services/journeyPlanner/journeyOverlay.js';
import { setJourneyData, ensureJourneyLayers, createJourneyMarkers, syncLiveFix, JOURNEY_SOURCE } from '../src/utils/journeyMapLayers.js';
import { createRouteReveal } from './routeReveal.js';
import { createRevealFlow } from './revealFlow.js';
import gtfs from '../src/data/gtfs_expanded.json';
import emt from '../src/data/emt_stops.json';

setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs'); // same worker setup as MapView.jsx

// ---------- config ----------
const q = new URLSearchParams(location.search);
const WHEN = new Date(2026, 10, 30, 10, 0, 0); // Monday 10:00, stable results
const FADE_MS = 150;
const TODAY_DELAY_MS = 350;
const VARIANTS = ['0', 'A', 'B', 'C', 'D'];
const NAMES = { 0: 'Today', A: 'Comet', B: 'Meet', C: 'LED wave', D: 'LED meet' };
const FREEZE = q.has('freeze') ? q.get('freeze') : null; // '0'..'1' or 'end'
const REDUCED = q.get('rm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;

const station = (id) => { const f = gtfs.features.find((x) => x.geometry.type === 'Point' && String(x.properties.stop_id) === String(id)); return { kind: 'station', id: String(id), name: f.properties.name, coordinates: f.geometry.coordinates }; };
const busStop = (name) => { const s = emt.find((x) => x.stopName === name); return { kind: 'busStop', id: s.stopCode, name: s.stopName, coordinates: s.coordinates }; };
const USER = { kind: 'user', name: 'You', coordinates: [-0.344, 39.468] };
// want: modes the first listed journey must contain ('metro' = metro rides only, 'bus' = bus rides only, 'both')
const JOURNEYS = [
  { label: '1  Ayora to Mislata (metro)', from: () => USER, to: () => station(75), want: 'metro' },
  { label: '2  Ayora to Colon (metro)', from: () => USER, to: () => station(70), want: 'metro' },
  { label: '3  Bus only (L30, Blasco Ibanez to Port)', from: () => busStop('Blasco Ibáñez - Doctor Manuel Candela'), to: () => busStop('Port - Pare Porta'), want: 'bus' },
  { label: '4  Bus + metro, transfer and walks (Ayora to Aeroport)', from: () => USER, to: () => station(182), want: 'both' },
  { label: '5  Long metro (Ayora to Rafelbunyol, L5/7 + L3)', from: () => USER, to: () => station(64), want: 'metro' },
];
const modesOf = (j) => { const m = new Set(j.legs.filter((l) => l.type === 'ride').map((l) => l.mode)); return m; };
const matches = (j, want) => { const m = modesOf(j); return want === 'both' ? m.has('metro') && m.has('bus') : want === 'metro' ? m.has('metro') && !m.has('bus') : m.has('bus') && !m.has('metro'); };

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const sel = $('journey'); JOURNEYS.forEach((j, i) => sel.add(new Option(j.label, i)));
sel.value = String(Math.max(0, Math.min(4, (parseInt(q.get('journey'), 10) || 1) - 1)));
let variant = VARIANTS.includes(q.get('variant')) ? q.get('variant') : 'A';
let theme = q.get('theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
document.documentElement.setAttribute('data-theme', theme);
if (q.get('ui')) document.body.classList.add(q.get('ui')); // ui=min: status only, ui=none: bar only
if (q.get('dur')) $('dur').value = q.get('dur');
if (q.get('load')) $('load').value = q.get('load');
const dur = () => +$('dur').value;
if (q.get('zoom')) $('zoom').value = q.get('zoom');
const zoomMs = () => +$('zoom').value;
$('zoom').oninput = () => { $('zoomv').textContent = `${zoomMs()} ms`; };
const simLoad = () => +$('load').value;
const slowmo = () => ($('slow').checked ? 4 : 1);
const statusEl = $('status');
const stats = { variant: '', durMs: 0, legs: 0, resolveMs: null, firstResolveMs: null, handoverMs: null, frames: 0, fps: null, drawMsAvg: null, drawMsMax: null, plan: '' };
const showStatus = () => {
  statusEl.textContent = `variant ${stats.variant} ${NAMES[stats.variant] ?? ''} | ${variant === '0' ? 'dur n/a' : `dur ${stats.durMs} ms${slowmo() > 1 ? ' (x4 slow)' : ''}`} | legs ${stats.legs} | resolve ${stats.resolveMs ?? '-'} ms | frames ${stats.frames} | avg ${stats.fps ?? '-'} fps${stats.drawMsAvg !== null ? ` | draw ${stats.drawMsAvg} ms/frame` : ''}\n${stats.plan}`;
};
$('dur').oninput = () => { $('durv').textContent = `${dur()} ms`; };
$('load').oninput = () => { $('loadv').textContent = `${simLoad()} ms`; };
$('dur').oninput(); $('load').oninput();
$('gear').onclick = () => $('hud').classList.toggle('open');

// ---------- map ----------
const proto = new Protocol();
addProtocol('pmtiles', proto.tile);
const styleFor = (th) => {
  const f = th === 'dark' ? 'dark' : 'white'; // MapView THEME_FLAVOURS
  const dir = getBasemapDir();
  return { version: 8, glyphs: `${dir}/fonts/{fontstack}/{range}.pbf`, sprite: `${dir}/sprites/${f}`, sources: { protomaps: { type: 'vector', url: `pmtiles://${getBasemapArchive()}`, attribution: '' } }, layers: [...buildVectorNoLabels(f), ...buildVectorLabels(f, 'en')] };
};
const ok = await probeOfflineBasemap(getBasemapArchive(), (...a) => fetch(...a), proto);
if (!ok) statusEl.textContent = 'offline basemap missing';
const map = new MapLibreMap({ container: 'map', style: styleFor(theme), center: [-0.3763, 39.4699], zoom: 12.2, attributionControl: false, maxTileCacheZoomLevels: 5, fadeDuration: 0 });
let layerData = { lines: [], dots: [] }; // what the real layers should show (restored after a style swap)
const putLayers = (data) => { layerData = data; setJourneyData(map, data); };
await new Promise((r) => map.once('load', r));
ensureJourneyLayers(map);

let phase = 'idle'; let runTok = 0; let rafId = 0; let activeRedraw = null;

// ---------- canvas ----------
const cv = $('fx'); const ctx = cv.getContext('2d');
let W = 0; let H = 0; let dpr = 1;
const sizeCanvas = () => {
  const r = map.getContainer().getBoundingClientRect(); dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
};
sizeCanvas(); map.on('resize', () => { sizeCanvas(); drawIdle(); });
const clear = () => { cv.style.opacity = '1'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H); };

// ---------- colour + math helpers ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const WHITE = [255, 255, 255]; const BLACK = [0, 0, 0];
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const smooth = (t) => { const x = clamp(t); return x * x * (3 - 2 * x); };
const bisect = (reached) => { let lo = 0; let hi = 1.2; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (reached(m)) hi = m; else lo = m; } return hi; };
const mdist = (a, b) => { const dx = (a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180) * 111320; const dy = (a[1] - b[1]) * 110540; return Math.hypot(dx, dy); };
const isDark = () => theme === 'dark';
const raf = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((res) => { const t0 = performance.now(); const f = () => (performance.now() - t0 >= ms ? res() : requestAnimationFrame(f)); f(); });
const settled = async () => { await raf(); await raf(); if (!(map.loaded() && !map.isMoving())) await Promise.race([new Promise((r) => map.once('idle', r)), sleep(8000)]); await raf(); };

// ---------- journey model ----------
const plans = {};
const getJourney = (i) => (plans[i] ??= (async () => {
  const J = JOURNEYS[i]; const p = await planJourney(J.from(), J.to(), WHEN);
  const j = p.journeys.find((x) => matches(x, J.want)) ?? p.journeys[0];
  if (!j) throw new Error(`no journey (${p.status})`);
  return { journey: j, matched: matches(j, J.want), n: p.journeys.length };
})());

let model = null;
const buildModel = (journey, shapes) => {
  const built = buildJourneyOverlay({ journey, view: 'detail', step: null, position: null }, shapes);
  let off = 0; let prev = null; const legs = [];
  built.lines.forEach((l) => {
    const pts = l.coords; const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + mdist(pts[k - 1], pts[k]));
    if (prev) off += mdist(prev, pts[0]);
    legs.push({ pts, cum, off, len: cum[cum.length - 1], color: hex(l.color), colorHex: l.color, dash: l.dash, w: l.dash ? 3.5 : 4.5, sx: new Float64Array(pts.length), sy: new Float64Array(pts.length), px: new Float64Array(pts.length), offPx: 0 });
    off += cum[cum.length - 1]; prev = pts[pts.length - 1];
  });
  const L = off;
  const along = (leg, c) => {
    let best = Infinity; let at = leg.off; const cl = Math.cos(c[1] * Math.PI / 180);
    for (let k = 0; k < leg.pts.length - 1; k++) {
      const a = leg.pts[k]; const b = leg.pts[k + 1];
      const ax = a[0] * cl; const ay = a[1]; const bx = b[0] * cl; const by = b[1];
      const dx = bx - ax; const dy = by - ay; const t = clamp(dx * dx + dy * dy ? ((c[0] * cl - ax) * dx + (c[1] - ay) * dy) / (dx * dx + dy * dy) : 0);
      const e = Math.hypot(ax + dx * t - c[0] * cl, ay + dy * t - c[1]);
      if (e < best) { best = e; at = leg.off + leg.cum[k] + t * (leg.cum[k + 1] - leg.cum[k]); }
    }
    return at;
  };
  // buildJourneyOverlay pushes one dot per stop of each Ride Leg in order, then the Destination
  const dots = []; let n = 0;
  journey.legs.forEach((leg, i) => {
    if (leg.type !== 'ride') return;
    const cnt = legCoords(leg).length;
    for (let k = 0; k < cnt; k++) { const d = built.dots[n++]; dots.push({ ...d, d: along(legs[i], d.coord) }); }
  });
  const last = built.dots[n]; dots.push({ ...last, d: L });
  return { built, legs, L, dots, passU: null };
};
const straightModel = (journey) => buildModel(journey, new Map());

// ---------- projection ----------
let kPx = 1; // screen px per metre, whole journey
const project = () => {
  let offPx = 0; let prevEnd = null;
  for (const leg of model.legs) {
    const n = leg.pts.length;
    for (let k = 0; k < n; k++) { const p = map.project(leg.pts[k]); leg.sx[k] = p.x; leg.sy[k] = p.y; leg.px[k] = k ? leg.px[k - 1] + Math.hypot(p.x - leg.sx[k - 1], p.y - leg.sy[k - 1]) : 0; }
    if (prevEnd) offPx += Math.hypot(leg.sx[0] - prevEnd[0], leg.sy[0] - prevEnd[1]);
    leg.offPx = offPx; offPx += leg.px[n - 1]; prevEnd = [leg.sx[n - 1], leg.sy[n - 1]];
  }
  kPx = offPx / (model.L || 1);
};
const seg = (leg, d) => { let lo = 0; let hi = leg.cum.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (leg.cum[m] <= d) lo = m; else hi = m - 1; } return Math.max(0, lo); };
const segPt = (leg, i, d) => { const c0 = leg.cum[i]; const c1 = leg.cum[i + 1] ?? c0; const t = c1 > c0 ? clamp((d - c0) / (c1 - c0)) : 0; const j = Math.min(i + 1, leg.pts.length - 1); return [leg.sx[i] + (leg.sx[j] - leg.sx[i]) * t, leg.sy[i] + (leg.sy[j] - leg.sy[i]) * t]; };
const legIdx = (d) => { const ls = model.legs; for (let i = 0; i < ls.length; i++) if (d <= ls[i].off + ls[i].len) return i; return ls.length - 1; };
const posAt = (d) => { const leg = model.legs[legIdx(d)]; const a = clamp(d - leg.off, 0, leg.len); return segPt(leg, seg(leg, a), a); };
const legAt = (d) => model.legs[legIdx(d)];
// Calls fn(leg, a, b) with a path traced for each leg part inside global distances [d0, d1]
const eachRange = (d0, d1, fn) => {
  for (const leg of model.legs) {
    const a = Math.max(d0, leg.off) - leg.off; const b = Math.min(d1, leg.off + leg.len) - leg.off;
    if (b - a <= 0.01 || leg.pts.length < 2) continue;
    const i0 = seg(leg, a); const i1 = seg(leg, b);
    ctx.beginPath(); const s = segPt(leg, i0, a); ctx.moveTo(s[0], s[1]);
    for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(leg.sx[i], leg.sy[i]);
    const e = segPt(leg, i1, b); ctx.lineTo(e[0], e[1]);
    const pa = leg.px[i0] + (leg.px[Math.min(i0 + 1, leg.px.length - 1)] - leg.px[i0]) * (leg.cum[i0 + 1] > leg.cum[i0] ? (a - leg.cum[i0]) / (leg.cum[i0 + 1] - leg.cum[i0]) : 0);
    fn(leg, a, b, pa);
  }
};

// ---------- drawing pieces ----------
let FA = 1; // global fade
const setA = (a) => { ctx.globalAlpha = clamp(a) * FA; };
const GLOW = () => (isDark() ? 'lighter' : 'source-over');
const haloColor = (leg) => (isDark() ? mix(leg.color, WHITE, 0.12) : mix(leg.color, BLACK, 0.05));

const halo = (d0, d1, k = 1) => {
  if (d1 - d0 < 0.01 || k <= 0) return;
  const layers = isDark() ? [[17, 0.06], [11, 0.11], [7, 0.17]] : [[16, 0.12], [11, 0.2], [7.5, 0.3]];
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.globalCompositeOperation = GLOW();
  for (const [w, a] of layers) {
    ctx.lineWidth = w;
    eachRange(d0, d1, (leg) => { setA(a * k * (leg.dash ? 0.55 : 1)); ctx.strokeStyle = rgb(haloColor(leg)); ctx.stroke(); });
  }
  ctx.globalCompositeOperation = 'source-over';
};
// The exact look of the real layers: ride 4.5 px solid, walk 3.5 px dashed [1.2, 1.6] x width, round caps.
const core = (d0, d1, wMul = 1, alpha = 1) => {
  if (d1 - d0 < 0.01) return;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalCompositeOperation = 'source-over';
  eachRange(d0, d1, (leg, _a, _b, pa) => {
    ctx.lineWidth = leg.w * wMul; ctx.strokeStyle = leg.colorHex; setA(alpha);
    if (leg.dash) { ctx.setLineDash([1.2 * leg.w, 1.6 * leg.w]); ctx.lineDashOffset = pa; } else ctx.setLineDash([]);
    ctx.stroke();
  });
  ctx.setLineDash([]); ctx.lineDashOffset = 0;
};
const orb = (x, y, r, stops, comp = GLOW()) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([o, c]) => g.addColorStop(o, c));
  ctx.globalCompositeOperation = comp; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
};
// Bright head: white-hot on dark; on light a white bulb ringed in the saturated line colour (white alone vanishes).
const headGlow = (d, k = 1, R = 1) => {
  const [x, y] = posAt(d); const leg = legAt(d); const c = leg.color;
  setA(k);
  if (isDark()) {
    orb(x, y, 26 * R, [[0, 'rgba(255,255,255,1)'], [0.14, 'rgba(255,255,255,.9)'], [0.34, rgb(mix(c, WHITE, 0.35), 0.55)], [0.7, rgb(c, 0.14)], [1, rgb(c, 0)]]);
  } else {
    const dk = mix(c, BLACK, 0.15);
    orb(x, y, 15 * R, [[0, rgb(dk, 0.6)], [0.55, rgb(dk, 0.2)], [1, rgb(dk, 0)]]);
    setA(k); ctx.fillStyle = '#fff'; ctx.strokeStyle = rgb(dk); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 5.2 * R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
};
// Glowing tail behind a head that moves in direction dir (+1 forward, -1 backward) from global distance h.
const tail = (h, dir, tailPx, k = 1) => {
  const T = 18; const tm = tailPx / kPx; const dm = tm / T;
  ctx.lineCap = 'butt'; ctx.setLineDash([]); ctx.globalCompositeOperation = GLOW();
  for (let j = 0; j < T; j++) {
    const r = 1 - j / T; // 1 at the head
    let a = h - dir * j * dm; let b = h - dir * (j + 1) * dm; if (a > b) [a, b] = [b, a];
    a = clamp(a, 0, model.L); b = clamp(b, 0, model.L); if (b - a < 0.01) continue;
    const mid = legAt((a + b) / 2); const c = mid.color;
    const col = isDark() ? mix(c, WHITE, r ** 2.2 * 0.9) : mix(c, BLACK, 0.12 * r);
    const base = mid.dash ? 3.5 : 4.5;
    ctx.lineWidth = base * (0.9 + 1.1 * r) + (isDark() ? 0 : 1.5 * r);
    eachRange(a, b, () => { setA(k * (0.07 + 0.93 * r ** 1.6)); ctx.strokeStyle = rgb(col); ctx.stroke(); });
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'round';
};
const ringAt = (x, y, tr, maxR, k = 1) => {
  if (tr <= 0 || tr >= 1) return;
  const r = 5 + maxR * easeOut(tr); const a = (1 - tr) ** 1.3 * k;
  ctx.globalCompositeOperation = GLOW(); ctx.lineWidth = 0.8 + 2.4 * (1 - tr); setA(a);
  ctx.strokeStyle = isDark() ? '#fff' : 'rgb(0,0,0)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
};

// ---------- stop dots ----------
const DOT = { small: 3.5, ring: 6.5, stroke: 3 };
const drawDot = (d, tms) => {
  const [x, y] = project1(d.coord); const c = hex(d.color); const lit = tms !== null && tms >= 0;
  ctx.globalCompositeOperation = 'source-over';
  if (!lit) { // not reached yet: a small dim dot
    setA(isDark() ? 0.5 : 0.6); ctx.fillStyle = rgb(c); ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); return;
  }
  const PT = 280; const sc = tms >= PT ? 1 : 1 + 0.5 * Math.sin(Math.PI * (tms / PT)) * (1 - 0.35 * (tms / PT));
  setA(1);
  if (d.ring) {
    const r = DOT.ring * sc;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = d.color; ctx.lineWidth = DOT.stroke; ctx.beginPath(); ctx.arc(x, y, r + DOT.stroke / 2, 0, Math.PI * 2); ctx.stroke();
  } else { ctx.fillStyle = d.color; ctx.beginPath(); ctx.arc(x, y, DOT.small * sc, 0, Math.PI * 2); ctx.fill(); }
  const RT = 380;
  if (tms < RT) { // expanding ring
    const t = tms / RT; ctx.globalCompositeOperation = GLOW(); setA((1 - t) * 0.7); ctx.lineWidth = 1.6;
    ctx.strokeStyle = isDark() ? rgb(mix(c, WHITE, 0.55)) : d.color; ctx.beginPath(); ctx.arc(x, y, (d.ring ? 10 : 5.5) + 10 * easeOut(t), 0, Math.PI * 2); ctx.stroke(); ctx.globalCompositeOperation = 'source-over';
  }
};
const project1 = (c) => { const p = map.project(c); return [p.x, p.y]; };

// ---------- variants ----------
// each variant: reached(d, u) says if the head (either) has passed distance d by progress u; draw(u, f) paints.
const TAIL = 110;
const V = {};
V.B = {
  reached: (d, u) => { const hh = ease(clamp(u)) * model.L / 2; return d <= hh + 0.5 || d >= model.L - hh - 0.5; },
  draw(u, f) {
    const hh = ease(clamp(u)) * model.L / 2; const hA = hh; const hB = model.L - hh;
    halo(0, hA); core(0, hA); halo(hB, model.L); core(hB, model.L);
    tail(hA, 1, TAIL * 0.7); tail(hB, -1, TAIL * 0.7);
    if (u < 1) { headGlow(hA); headGlow(hB); }
    const tr = clamp((u - 0.84) / (1 + f - 0.84)); const [x, y] = posAt(model.L / 2);
    if (tr > 0) { const fl = Math.sin(Math.PI * clamp(tr * 1.6)) ; setA(fl); orb(x, y, 44, isDark() ? [[0, 'rgba(255,255,255,.95)'], [0.25, 'rgba(255,255,255,.5)'], [1, 'rgba(255,255,255,0)']] : [[0, rgb(mix(legAt(model.L / 2).color, BLACK, 0.1), 0.5)], [1, rgb(legAt(model.L / 2).color, 0)]]); }
    ringAt(x, y, tr, 30); ringAt(x, y, clamp((tr - 0.12) / 0.88), 46, 0.6);
  },
};
// LED strip: small dots ~9 px apart along the true path
const LED_GAP = 9;
const leds = () => {
  const out = []; let k = 0;
  for (const leg of model.legs) {
    const n = leg.pts.length; if (n < 2) continue; const total = leg.px[n - 1]; let i = 0;
    for (let s = Math.ceil((leg.offPx - LED_GAP / 2) / LED_GAP) * LED_GAP + LED_GAP / 2; s - leg.offPx <= total; s += LED_GAP) {
      const lp = s - leg.offPx; if (lp < 0) continue;
      while (i < n - 2 && leg.px[i + 1] < lp) i++;
      const span = leg.px[i + 1] - leg.px[i]; const t = span > 0 ? clamp((lp - leg.px[i]) / span) : 0;
      out.push({ x: leg.sx[i] + (leg.sx[i + 1] - leg.sx[i]) * t, y: leg.sy[i] + (leg.sy[i + 1] - leg.sy[i]) * t, d: leg.off + leg.cum[i] + (leg.cum[i + 1] - leg.cum[i]) * t, leg });
      k++;
    }
  }
  return out;
};
const UNLIT = [140, 150, 170];
const drawLeds = (list, stateOf) => {
  const dark = isDark();
  for (const led of list) {
    const { s, g, k } = stateOf(led.d); if (k <= 0.02) continue;
    let col = mix(UNLIT, led.leg.color, s);
    col = dark ? mix(col, WHITE, clamp(g * 1.15)) : mix(col, mix(led.leg.color, BLACK, 0.3), clamp(g));
    const r = (1.45 + 0.8 * s + 1.9 * g) * (0.5 + 0.5 * k + (k < 1 ? 0 : 0));
    const a = (dark ? 0.2 + 0.8 * Math.max(s, g) : 0.3 + 0.7 * Math.max(s, g)) * k;
    if (g > 0.04) {
      const gr = 9 + 14 * g;
      setA(g * (dark ? 0.6 : 0.85)); orb(led.x, led.y, dark ? gr : 7 + 9 * g, dark ? [[0, rgb(mix(led.leg.color, WHITE, 0.6), 1)], [0.4, rgb(led.leg.color, 0.35)], [1, rgb(led.leg.color, 0)]] : [[0, rgb(mix(led.leg.color, BLACK, 0.15), 0.75)], [0.5, rgb(led.leg.color, 0.3)], [1, rgb(led.leg.color, 0)]]);
    }
    ctx.globalCompositeOperation = 'source-over'; setA(a); ctx.fillStyle = rgb(col); ctx.beginPath(); ctx.arc(led.x, led.y, r, 0, Math.PI * 2); ctx.fill();
    if (!dark && g > 0.3) { setA(g * k); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(led.x, led.y, r * 0.5, 0, Math.PI * 2); ctx.fill(); }
  }
};
const pulse = (rp) => Math.exp(-((rp / (rp < 0 ? 13 : 36)) ** 2)); // rp: px behind the head (negative = ahead)
const SETTLE_PX = 75;
const TC = 0.74; // C: wave phase ends here, then the gaps fill
V.C = {
  trail: () => 90 / kPx,
  reached(d, u) { return ease(clamp(u / TC)) * (model.L + 90 / (kPx || 1)) >= d - 0.5; },
  draw(u) {
    const h = ease(clamp(u / TC)) * (model.L + this.trail());
    const uf = smooth((u - 0.66) / 0.34); // gaps fill into the line
    drawLeds(leds(), (d) => { const rp = (h - d) * kPx; return { s: rp > 0 ? smooth(rp / SETTLE_PX) : 0, g: u < TC + 0.04 ? pulse(rp) * (1 - smooth((u - TC) / 0.08)) : 0, k: 1 - uf }; });
    if (uf > 0) { halo(0, model.L, uf); core(0, model.L, 0.3 + 0.7 * uf, uf); }
    if (u < TC) headGlow(clamp(h, 0, model.L), 0.55, 0.8);
  },
};
V.D = {
  reached: (d, u) => { const hh = ease(clamp(u / 0.5)) * model.L / 2; return d <= hh + 0.5 || d >= model.L - hh - 0.5; },
  draw(u) {
    const L = model.L; const mid = L / 2; const hh = ease(clamp(u / 0.5)) * mid; const hA = hh; const hB = L - hh;
    const ur = clamp((u - 0.5) / 0.34); const rr = easeOut(ur) * mid; const lag = 28 / kPx;
    const solidR = u < 0.5 ? 0 : ur < 1 ? Math.max(0, rr - lag) : mid;
    drawLeds(leds(), (d) => {
      const sA = d <= hA ? smooth((hA - d) * kPx / SETTLE_PX) : 0; const sB = d >= hB ? smooth((d - hB) * kPx / SETTLE_PX) : 0;
      let s = Math.max(sA, sB); let g = 0;
      if (u < 0.5) g = Math.max(pulse((hA - d) * kPx), pulse((d - hB) * kPx));
      else {
        s = Math.max(s, smooth((u - 0.5) / 0.1));
        if (ur < 1) g = Math.exp(-((((Math.abs(d - mid) - rr) * kPx) / 15) ** 2)) * (1 - 0.35 * ur);
      }
      return { s, g, k: u >= 0.5 && Math.abs(d - mid) < solidR ? 0 : 1 };
    });
    if (solidR > 0) { halo(mid - solidR, mid + solidR); core(mid - solidR, mid + solidR); }
    const [mx, my] = posAt(mid); const tc = (u - 0.5) / 0.22;
    const fl = u < 0.5 ? smooth((u - 0.38) / 0.12) * 0.7 : tc < 1 ? (1 - tc) ** 1.5 : 0;
    if (fl > 0.01) { setA(fl); orb(mx, my, isDark() ? 36 : 28, isDark() ? [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.4)'], [1, 'rgba(255,255,255,0)']] : [[0, rgb(mix(legAt(mid).color, BLACK, 0.1), 0.4)], [0.5, rgb(legAt(mid).color, 0.15)], [1, rgb(legAt(mid).color, 0)]]); }
    if (u < 0.5) { headGlow(hA, 0.6, 0.8); headGlow(hB, 0.6, 0.8); }
  },
};

// ---------- frame ----------
let passCache = null;
const computePass = () => {
  const reached = V[variant]?.reached; if (!reached) return;
  project(); passCache = model.dots.map((d) => bisect((u) => reached(d.d, u)));
};
let curU = 0; let curD = 700;
const frame = (u, Dm = curD) => {
  curU = u; clear(); if (!V[variant] || !model) return;
  // The fade is the canvas element's opacity, so overlapping shapes (a ring dot over a small dot) never leak through each other.
  const f = FADE_MS / Dm; const fade = u <= 1 ? 1 : clamp(1 - (u - 1) / f); cv.style.opacity = String(fade); if (fade <= 0) return;
  project();
  if (!passCache || passCache.length !== model.dots.length) computePass();
  V[variant].draw(clamp(u, 0, 1 + f), f);
  // small dots first, then the ring dots: the same order as the real layers
  [false, true].forEach((ring) => model.dots.forEach((d, i) => { if (Boolean(d.ring) === ring) drawDot(d, u >= passCache[i] ? (u - passCache[i]) * Dm : null); }));
  FA = 1;
};
// dim stop dots only: used while the camera moves and the shapes load (no line is drawn)
const drawIdle = () => {
  if (phase !== 'loading' || !model || !V[variant]) return;
  clear(); FA = 1; project(); model.dots.forEach((d) => drawDot(d, null));
};

// ---------- run ----------
const fitCamera = (frameCoords, ms) => new Promise((res) => {
  const b = frameCoords.reduce((acc, p) => acc.extend(p), new LngLatBounds(frameCoords[0], frameCoords[0]));
  const topPad = document.body.classList.contains('none') ? 40 : document.body.classList.contains('min') ? 70 : 110;
  const done = () => res();
  map.once('moveend', done);
  map.fitBounds(b, fitBoundsOptions({ top: topPad, bottom: 92, left: 46, right: 46 }, { maxZoom: 16, duration: ms, essential: true }));
  if (ms > 0) sleep(ms + 900).then(done);
});
const layersRendered = () => new Promise((res) => {
  let fin = false; const end = () => { if (fin) return; fin = true; map.off('sourcedata', h); raf().then(raf).then(res); };
  const h = (e) => { if (e.sourceId === JOURNEY_SOURCE && e.isSourceLoaded) map.once('render', end); };
  map.on('sourcedata', h); sleep(1500).then(end); // safety only: routeReveal waits for this promise
});
const handover = async () => { const t = performance.now(); putLayers(model.built); await layersRendered(); stats.handoverMs = Math.round(performance.now() - t); };
const resolveAll = async (journey, onLeg) => {
  const shapes = new Map(); const t0 = performance.now(); let worst = 0;
  await Promise.all(journey.legs.map(async (leg, i) => { const c = await resolveLegShape(leg).catch(() => null); const at = performance.now() - t0; worst = Math.max(worst, at); if (c) shapes.set(i, c); if (onLeg) await onLeg(i, c, at); }));
  return { shapes, ms: Math.round(worst) }; // the slowest leg's own resolve time, not the simulated delay after it
};

// ---------- variant A: Comet (routeReveal.js + revealFlow.js) ----------
const stress = { shapes: 'normal', tint: false }; // shapes: normal | slow | fail | partial | offline (simulated, no real network change)
const TINT = '#e6007e';
let markers = null; let fix = null; let onMoveEnd = null;
const buildA = (journey, shapes) => {
  const b = buildJourneyOverlay({ journey, view: 'detail', step: null, position: null }, shapes);
  return stress.tint ? { ...b, lines: b.lines.map((l) => (l.dash ? l : { ...l, color: TINT })) } : b;
};
const clearMarkers = () => { if (onMoveEnd) map.off('moveend', onMoveEnd); onMoveEnd = null; markers?.remove(); markers = null; fix?.remove(); fix = null; };
const flow = createRevealFlow({
  map, zoomMs: () => zoomMs(), idOf: (j) => j.id,
  makeReveal: (onHandover) => createRouteReveal(map, { durationMs: () => dur(), isDark, onHandover }),
  build: buildA,
  putLayers: (data) => { putLayers(data); const t = performance.now(); return layersRendered().then(() => { stats.handoverMs = Math.round(performance.now() - t); }); },
  fitCamera: (frame, ms) => fitCamera(frame, REDUCED || FREEZE !== null ? 0 : ms),
  resolveShape: async (leg, i) => {
    const m = stress.shapes;
    if (m === 'fail' || m === 'offline') { await sleep(60); throw new Error(m); }
    if (m === 'partial' && i % 2 === 0) throw new Error('partial');
    if (m === 'slow') await sleep(1200 + 400 * i);
    return resolveLegShape(leg);
  },
});
const runA = async () => {
  const tok = ++runTok; cancelAnimationFrame(rafId); if (activeRedraw) map.off('move', activeRedraw); activeRedraw = null; clear();
  clearMarkers(); flow.close(); putLayers({ lines: [], dots: [] }); phase = 'loading'; window.__ready = false;
  Object.assign(stats, { variant, durMs: dur(), frames: 0, fps: null, drawMsAvg: null, drawMsMax: null, resolveMs: null, handoverMs: null, plan: '' }); showStatus();
  let plan;
  try { plan = await getJourney(+sel.value); } catch (e) { stats.plan = `plan failed: ${e.message}`; showStatus(); return; }
  if (tok !== runTok || variant !== 'A') return;
  const { journey } = plan; window.__journey = journey; stats.legs = journey.legs.length;
  stats.plan = journey.legs.map((l) => (l.type === 'walk' ? `walk ${Math.round(l.metres)}m` : `${l.mode} ${l.lines.join('/')} (${l.stopIds.length} stops)`)).join(' > ');
  const built = buildA(journey, new Map());
  markers = createJourneyMarkers(map, built); fix = syncLiveFix(map, null, USER.coordinates);
  onMoveEnd = () => markers?.place({ view: 'detail', sheetSize: 'medium' }); map.on('moveend', onMoveEnd); markers.place({ view: 'detail', sheetSize: 'medium' });
  const t0 = performance.now(); window.__revealStart = t0;
  await flow.open(journey, String(sel.value));
  if (tok !== runTok) return;
  phase = 'done'; stats.frames = flow.reveal.stats.frames; showStatus(); window.__ready = true;
};

let todayInfo = null;
// variant 0 at an exact time (frame capture): a leg is snapped once its resolve time + the simulated delay has passed
const today = async (ms) => {
  const { journey, shapes, times } = todayInfo;
  model = buildModel(journey, new Map([...shapes].filter(([i]) => times[i] + TODAY_DELAY_MS + simLoad() <= ms))); putLayers(model.built); await settled();
};

async function run() {
  if (variant === 'A') return runA();
  flow.close(); clearMarkers();
  const tok = ++runTok; cancelAnimationFrame(rafId); phase = 'loading'; passCache = null;
  if (activeRedraw) map.off('move', activeRedraw); activeRedraw = null;
  putLayers({ lines: [], dots: [] }); clear(); model = null;
  Object.assign(stats, { variant, durMs: dur(), frames: 0, fps: null, drawMsAvg: null, drawMsMax: null, resolveMs: null, handoverMs: null, plan: '' }); showStatus();
  window.__ready = false;
  let plan;
  try { plan = await getJourney(+sel.value); } catch (e) { stats.plan = `plan failed: ${e.message}`; showStatus(); return; }
  if (tok !== runTok) return;
  const { journey } = plan; stats.legs = journey.legs.length;
  stats.plan = `${plan.matched ? '' : 'NO MATCH, first listed. '}${journey.legs.map((l) => (l.type === 'walk' ? `walk ${Math.round(l.metres)}m` : `${l.mode} ${l.lines.join('/')} (${l.stopIds.length} stops)`)).join(' > ')}`;
  model = straightModel(journey); curD = dur();
  const still = REDUCED || FREEZE !== null; // no ease: jump the camera
  if (!still) map.jumpTo({ center: [-0.3763, 39.4699], zoom: 12.2 });
  const stub = model; // a Leg that resolves after a variant change must not touch a newer model

  if (variant === '0') { // Today: straight stop-to-stop lines at once, each leg snaps when its shape resolves
    putLayers(stub.built); const shapes = new Map(); const times = [];
    const cam = fitCamera(stub.built.frame, still ? 0 : zoomMs());
    const r = await resolveAll(journey, async (i, c, ms) => {
      times[i] = ms; if (c) shapes.set(i, c);
      if (FREEZE !== null) return;
      await sleep(TODAY_DELAY_MS + simLoad()); if (tok !== runTok) return;
      model = buildModel(journey, new Map([...shapes].filter(([k]) => times[k] !== undefined))); putLayers(model.built);
    });
    stats.resolveMs = r.ms; stats.firstResolveMs ??= r.ms; await cam; if (tok !== runTok) return;
    todayInfo = { journey, shapes, times };
    if (FREEZE !== null) await today(FREEZE === 'end' ? Infinity : parseFloat(FREEZE) * dur());
    phase = 'done'; showStatus(); await settled(); window.__ready = true; return;
  }

  // A-D: dots only while the camera moves and the shapes load, then the reveal
  drawIdle();
  activeRedraw = () => drawIdle(); map.on('move', activeRedraw);
  const cam = fitCamera(stub.built.frame, still ? 0 : zoomMs());
  const r = await resolveAll(journey);
  stats.resolveMs = r.ms; stats.firstResolveMs ??= r.ms; showStatus();
  if (simLoad()) await sleep(simLoad());
  await cam; if (activeRedraw) map.off('move', activeRedraw); activeRedraw = null;
  if (tok !== runTok) return;
  model = buildModel(journey, r.shapes); passCache = null; phase = 'ready';

  if (FREEZE !== null) {
    await settled(); if (tok !== runTok) return;
    if (FREEZE === 'end') { frame(1); await handover(); clear(); phase = 'done'; } else { frame(clamp(parseFloat(FREEZE), 0, 1.0)); }
    showStatus(); window.__ready = true; return;
  }
  if (REDUCED) { await handover(); clear(); phase = 'done'; showStatus(); return; }
  await play(tok);
}

const play = (tok) => new Promise((resolve) => {
  phase = 'play'; const Dm = dur(); const total = Dm * slowmo(); const fadeU = FADE_MS / Dm; curD = Dm;
  let drawSum = 0; let drawMax = 0; let t0 = null; let handed = false; let frames = 0; let tStart = null; let tEnd = null;
  const step = async (now) => {
    if (tok !== runTok) return resolve();
    t0 ??= now; tStart ??= now; const u = (now - t0) / total;
    if (u >= 1 && !handed) {
      handed = true; frame(1, Dm); frames++; tEnd = now; await handover();
      if (tok !== runTok) return resolve();
      t0 = performance.now() - total; rafId = requestAnimationFrame(step); return;
    }
    if (u >= 1 + fadeU) { clear(); phase = 'done'; stats.drawMsAvg = Math.round((drawSum / Math.max(1, frames - 1)) * 100) / 100; stats.drawMsMax = Math.round(drawMax * 100) / 100; stats.frames = frames; stats.fps = Math.round(((frames - 1) / Math.max(0.001, (tEnd - tStart) / 1000)) * 10) / 10; showStatus(); return resolve(); }
    const c0 = performance.now(); frame(u, Dm); const c = performance.now() - c0; drawSum += c; drawMax = Math.max(drawMax, c); frames++;
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
});

map.on('style.load', () => { ensureJourneyLayers(map); setJourneyData(map, layerData); drawIdle(); });

// ---------- controls ----------
const setVariant = (v) => {
  variant = v; $('vname').textContent = `${v}  ${NAMES[v]}`;
  const u = new URL(location.href); u.searchParams.set('variant', v); history.replaceState(null, '', u);
};
const cycle = (d) => { setVariant(VARIANTS[(VARIANTS.indexOf(variant) + d + VARIANTS.length) % VARIANTS.length]); run(); };
$('replay').onclick = () => run();
$('prev').onclick = () => cycle(-1); $('next').onclick = () => cycle(1);
sel.onchange = () => run();
$('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', theme);
  map.setStyle(styleFor(theme), { diff: false }); drawIdle(); if (phase === 'play') frame(curU);
};
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input[type=range], select')) { if (e.key === ' ') e.preventDefault(); }
  if (e.key === 'ArrowLeft') cycle(-1); else if (e.key === 'ArrowRight') cycle(1); else if (e.key === ' ') { e.preventDefault(); run(); }
});

// ---------- Stress menu (by hand): each button replays variant A with a disturbance ----------
const after = (ms, fn) => setTimeout(fn, ms);
const SYN = { originalEvent: { type: 'synthetic-gesture' } }; // MapLibre treats an eventData.originalEvent as a user gesture
const scenario = (name) => {
  stress.shapes = 'normal'; stress.tint = false; setVariant('A');
  const go = () => run();
  switch (name) {
    case 'gesture-reveal': go(); after(zoomMs() + 700 + 100, () => map.panBy([70, 30], { duration: 0 }, SYN)); break;
    case 'gesture-zoom': go(); after(50, () => map.panBy([70, 30], { duration: 0 }, SYN)); break;
    case 'theme-flip': go(); after(zoomMs() + 700 + 120, () => $('theme').click()); break;
    case 'slow': stress.shapes = 'slow'; go(); break;
    case 'fail': stress.shapes = 'fail'; go(); break;
    case 'partial': stress.shapes = 'partial'; go(); break;
    case 'rapid': { let n = 0; const t = setInterval(() => { sel.value = String(n % 5); run(); if (++n >= 20) clearInterval(t); }, 40); break; }
    case 'live': go(); [60, 120, 180].forEach((ms) => after(zoomMs() + 700 + ms, () => { stress.tint = !stress.tint; if (flow.id) { const j = { ...window.__journey }; flow.update(j); } })); break;
    case 'cpu': go(); after(zoomMs() + 700 + 80, () => { const e = performance.now() + 200; while (performance.now() < e); }); break;
    default: break;
  }
};
$('stressBtn').onclick = () => $('stress').classList.toggle('open');
document.querySelectorAll('#stress button[data-s]').forEach((b) => { b.onclick = () => scenario(b.dataset.s); });

// ---------- harness hooks (screenshots, frame capture) ----------
window.__stats = stats; window.__map = map; Object.defineProperty(window, '__phase', { get: () => phase });
window.__settle = settled;
window.__draw = async (u) => { if (variant === '0') return today(u * dur()); frame(u, dur()); };
window.__handover = () => handover(); // frame capture: layers on, canvas still up so the fade can be shot
window.__finish = async () => { clear(); phase = 'done'; };
window.__run = run; window.__flow = flow; window.__stress = stress; window.__scenario = scenario; window.__markers = () => markers; window.__layerData = () => layerData;

setVariant(variant);
run();
