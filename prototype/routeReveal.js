// Route reveal "Comet" (variant A): a bright head draws the planned route over the map, then the real layers take over.
// Self-contained: the only imports are the pure geometry helpers. Could be lifted into the app unchanged.
//
//   const reveal = createRouteReveal(map, { durationMs: 300 /* or () => ms */, onHandover, isDark });
//   reveal.preview({ dots })            // optional: dim stop dots while the camera moves / shapes load
//   reveal.start({ lines, dots })       // -> Promise<'done' | 'cancelled'>; lines [{coords, color, dash}], dots [{coord, color, ring}]
//   reveal.crossfade(oldLines, commit)  // a late leg: canvas shows the old lines, commit() swaps the layers, canvas fades 150 ms
//   reveal.cancel()                     // stop at once, no handover
//   reveal.destroy()                    // cancel and refuse further work
//
// The canvas stays fully opaque until onHandover()'s promise resolves (the map confirmed it rendered the real layers), so there is
// never a frame without a route. handoverMaxMs is only a safety net for a map that never reports (cold swiftshader load measured
// 2.4 s for the page's own wait; 2500 ms is just above that). onHandover() must put the real layers on the map and may return a promise (resolve once they are rendered). The canvas
// exists only while animating, sits just above the map's GL canvas (below markers), has DPR capped at 2, pointer-events none, aria-hidden.
import { clamp, ease, easeOut, dotReach, cleanCoords, cumulative, segIndex, pointAt, nearestAlong, metres } from './revealMath.js';

const TAIL_PX = 110;
const DASH = { shift: 0.3 }; // phase of the walk dashes in line widths (tuned against MapLibre, see NOTES)
const hex = (h) => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h));
  if (!m) return [128, 128, 128];
  const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const n = parseInt(s, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const WHITE = [255, 255, 255]; const BLACK = [0, 0, 0];
const mq = (q) => { try { return Boolean(globalThis.matchMedia?.(q).matches); } catch { return false; } };

export function createRouteReveal(map, opts = {}) {
  const { onHandover, isDark = () => false, fadeMs = 150, handoverMaxMs = 2500, holdMs = 0 } = opts; // holdMs: test hook, keeps the final frame before the fade
  const durationMs = () => (typeof opts.durationMs === 'function' ? opts.durationMs() : (opts.durationMs ?? 300)); // a function lets a slider change it per reveal
  const reduced = opts.reducedMotion ?? (() => mq('(prefers-reduced-motion: reduce)'));
  const contrast = opts.highContrast ?? (() => mq('(prefers-contrast: more)'));
  const stats = { frames: 0, drawMs: [] };
  let cv = null; let ctx = null; let W = 0; let H = 0; let dpr = 1;
  let run = null; let tok = 0; let destroyed = false; let timers = []; let offs = []; let raf = 0;

  // ---------- canvas ----------
  const removeCanvas = () => { cv?.remove(); cv = null; ctx = null; W = 0; H = 0; };
  const ensureCanvas = () => {
    if (cv) { cv.style.transition = ''; cv.style.opacity = '1'; return true; }
    try {
      const c = document.createElement('canvas'); const x = c.getContext('2d');
      if (!x) return false;
      c.setAttribute('aria-hidden', 'true'); c.setAttribute('data-route-reveal', '1');
      Object.assign(c.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '1' });
      const host = map.getCanvasContainer?.() ?? map.getContainer(); const gl = map.getCanvas?.();
      host.insertBefore(c, gl && gl.parentNode === host ? gl.nextSibling : host.firstChild); // before the markers, so they paint above
      cv = c; ctx = x; size(); return true;
    } catch { cv?.remove(); cv = null; ctx = null; return false; }
  };
  const size = () => {
    const el = map.getContainer(); const w = el.clientWidth; const h = el.clientHeight; const d = Math.min(2, globalThis.devicePixelRatio || 1);
    if (cv.width && w === W && h === H && d === dpr) return;
    W = w; H = h; dpr = d; cv.width = Math.max(1, Math.round(w * d)); cv.height = Math.max(1, Math.round(h * d));
  };
  const clear = () => { size(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H); };

  // ---------- model ----------
  const buildLegs = (lines) => {
    const legs = []; let off = 0; let prevEnd = null;
    for (const l of Array.isArray(lines) ? lines : []) {
      const pts = cleanCoords(l?.coords); if (pts.length < 2) continue;
      const cum = cumulative(pts); const len = cum[cum.length - 1]; if (!(len > 0)) continue;
      if (prevEnd) off += metres(prevEnd, pts[0]);
      const n = pts.length;
      legs.push({ pts, cum, off, len, color: hex(l.color), colorHex: /^#[0-9a-f]{3,6}$/i.test(l.color) ? l.color : '#808080', dash: Boolean(l.dash), w: l.dash ? 3.5 : 4.5, sx: new Float64Array(n), sy: new Float64Array(n), px: new Float64Array(n) });
      off += len; prevEnd = pts[n - 1];
    }
    return { legs, L: off };
  };
  const buildDots = (dots, legs) => {
    const out = []; let prev = 0;
    for (const d of Array.isArray(dots) ? dots : []) {
      if (!d || !Array.isArray(d.coord) || !Number.isFinite(d.coord[0]) || !Number.isFinite(d.coord[1])) continue;
      let best = Infinity; let at = prev;
      for (const leg of legs) { // forward only, so a loop line keeps stops in order
        const a = nearestAlong(leg.pts, leg.cum, d.coord, Math.max(0, prev - leg.off)); if (a === null) continue;
        const e = metres(pointAt(leg.pts, leg.cum, a), d.coord); if (e < best) { best = e; at = leg.off + a; }
      }
      prev = at; out.push({ coord: d.coord, color: d.color, colorRgb: hex(d.color), ring: Boolean(d.ring), d: at });
    }
    return out;
  };
  const project = (r) => {
    let offPx = 0; let prevEnd = null;
    for (const leg of r.legs) {
      const n = leg.pts.length;
      for (let k = 0; k < n; k++) { const p = map.project(leg.pts[k]); leg.sx[k] = p.x; leg.sy[k] = p.y; leg.px[k] = k ? leg.px[k - 1] + Math.hypot(p.x - leg.sx[k - 1], p.y - leg.sy[k - 1]) : 0; }
      if (prevEnd) offPx += Math.hypot(leg.sx[0] - prevEnd[0], leg.sy[0] - prevEnd[1]);
      leg.offPx = offPx; offPx += leg.px[n - 1]; prevEnd = [leg.sx[n - 1], leg.sy[n - 1]];
    }
    r.kPx = r.L > 0 ? offPx / r.L : 1;
  };
  // A segment can cross the view with both ends outside, so test the bounding box of each leg.
  const onScreen = (r) => r.legs.some((leg) => { let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity; for (let k = 0; k < leg.sx.length; k++) { x0 = Math.min(x0, leg.sx[k]); x1 = Math.max(x1, leg.sx[k]); y0 = Math.min(y0, leg.sy[k]); y1 = Math.max(y1, leg.sy[k]); } return x0 < W && x1 > 0 && y0 < H && y1 > 0; });

  // ---------- drawing ----------
  const legIdx = (r, d) => { for (let i = 0; i < r.legs.length; i++) if (d <= r.legs[i].off + r.legs[i].len) return i; return r.legs.length - 1; };
  const segPt = (leg, i, d) => { const c0 = leg.cum[i]; const c1 = leg.cum[i + 1] ?? c0; const t = c1 > c0 ? clamp((d - c0) / (c1 - c0)) : 0; const j = Math.min(i + 1, leg.pts.length - 1); return [leg.sx[i] + (leg.sx[j] - leg.sx[i]) * t, leg.sy[i] + (leg.sy[j] - leg.sy[i]) * t]; };
  const posAt = (r, d) => { const leg = r.legs[legIdx(r, d)]; const a = clamp(d - leg.off, 0, leg.len); return segPt(leg, segIndex(leg.cum, a), a); };
  const eachRange = (r, d0, d1, fn) => {
    for (const leg of r.legs) {
      const a = Math.max(d0, leg.off) - leg.off; const b = Math.min(d1, leg.off + leg.len) - leg.off;
      if (b - a <= 0.01) continue;
      const i0 = segIndex(leg.cum, a); const i1 = segIndex(leg.cum, b);
      ctx.beginPath(); const s = segPt(leg, i0, a); ctx.moveTo(s[0], s[1]);
      for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(leg.sx[i], leg.sy[i]);
      const e = segPt(leg, i1, b); ctx.lineTo(e[0], e[1]);
      const j = Math.min(i0 + 1, leg.px.length - 1);
      const pa = leg.px[i0] + (leg.px[j] - leg.px[i0]) * (leg.cum[i0 + 1] > leg.cum[i0] ? (a - leg.cum[i0]) / (leg.cum[i0 + 1] - leg.cum[i0]) : 0);
      fn(leg, a, b, pa);
    }
  };
  const setA = (a) => { ctx.globalAlpha = clamp(a); };
  const glowMode = () => (isDark() ? 'lighter' : 'source-over');
  const haloColor = (leg) => (isDark() ? mix(leg.color, WHITE, 0.12) : mix(leg.color, BLACK, 0.05));
  const halo = (r, d0, d1) => {
    if (d1 - d0 < 0.01) return;
    const layers = isDark() ? [[17, 0.06], [11, 0.11], [7, 0.17]] : [[16, 0.12], [11, 0.2], [7.5, 0.3]];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.globalCompositeOperation = glowMode();
    for (const [w, a] of layers) { ctx.lineWidth = w; eachRange(r, d0, d1, (leg) => { setA(a * (leg.dash ? 0.55 : 1)); ctx.strokeStyle = rgb(haloColor(leg)); ctx.stroke(); }); }
    ctx.globalCompositeOperation = 'source-over';
  };
  // The exact look of the real layers: ride 4.5 px solid, walk 3.5 px dashed [1.2, 1.6] x width, round caps.
  const core = (r, d0, d1) => {
    if (d1 - d0 < 0.01) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalCompositeOperation = 'source-over';
    eachRange(r, d0, d1, (leg, a, b, pa) => {
      ctx.lineWidth = leg.w; ctx.strokeStyle = leg.colorHex; setA(1);
      if (leg.dash) { // MapLibre draws [1.2, 1.6] x width dashes scaled by 2^(zoom - floor(zoom)), caps included; match it so the handover has no step
        const D = DASH; const z = map.getZoom?.() ?? 0; const sc = 2 ** (z - Math.floor(z)); const on = 2.2 * leg.w * sc - leg.w;
        ctx.setLineDash([on, 2.8 * leg.w * sc - on]); ctx.lineDashOffset = pa + D.shift * leg.w * sc;
      } else ctx.setLineDash([]);
      ctx.stroke();
    });
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  };
  const orb = (x, y, rad, stops) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad); stops.forEach(([o, c]) => g.addColorStop(o, c));
    ctx.globalCompositeOperation = glowMode(); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
  };
  const headGlow = (r, d) => {
    const [x, y] = posAt(r, d); const c = r.legs[legIdx(r, d)].color; setA(1);
    if (isDark()) orb(x, y, 26, [[0, 'rgba(255,255,255,1)'], [0.14, 'rgba(255,255,255,.9)'], [0.34, rgb(mix(c, WHITE, 0.35), 0.55)], [0.7, rgb(c, 0.14)], [1, rgb(c, 0)]]);
    else {
      const dk = mix(c, BLACK, 0.15); orb(x, y, 15, [[0, rgb(dk, 0.6)], [0.55, rgb(dk, 0.2)], [1, rgb(dk, 0)]]);
      setA(1); ctx.fillStyle = '#fff'; ctx.strokeStyle = rgb(dk); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 5.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  };
  const tail = (r, h) => {
    const T = 18; const dm = (TAIL_PX / r.kPx) / T;
    ctx.lineCap = 'butt'; ctx.setLineDash([]); ctx.globalCompositeOperation = glowMode();
    for (let j = 0; j < T; j++) {
      const k = 1 - j / T; const a = clamp(h - (j + 1) * dm, 0, r.L); const b = clamp(h - j * dm, 0, r.L); if (b - a < 0.01) continue;
      const mid = r.legs[legIdx(r, (a + b) / 2)]; const col = isDark() ? mix(mid.color, WHITE, k ** 2.2 * 0.9) : mix(mid.color, BLACK, 0.12 * k);
      ctx.lineWidth = mid.w * (0.9 + 1.1 * k) + (isDark() ? 0 : 1.5 * k);
      eachRange(r, a, b, () => { setA(0.07 + 0.93 * k ** 1.6); ctx.strokeStyle = rgb(col); ctx.stroke(); });
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'round';
  };
  const drawDot = (d, tms, simple) => {
    const p = map.project(d.coord); const x = p.x; const y = p.y;
    if (x < -20 || y < -20 || x > W + 20 || y > H + 20) return;
    const c = d.colorRgb; ctx.globalCompositeOperation = 'source-over';
    if (tms === null) { setA(isDark() ? 0.5 : 0.6); ctx.fillStyle = rgb(c); ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); return; }
    const PT = 280; const sc = simple || tms >= PT ? 1 : 1 + 0.5 * Math.sin(Math.PI * (tms / PT)) * (1 - 0.35 * (tms / PT));
    setA(1);
    if (d.ring) { const rad = 6.5 * sc; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = d.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, rad + 1.5, 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.fillStyle = d.color; ctx.beginPath(); ctx.arc(x, y, 3.5 * sc, 0, Math.PI * 2); ctx.fill(); }
    if (!simple && tms < 380) { const t = tms / 380; ctx.globalCompositeOperation = glowMode(); setA((1 - t) * 0.7); ctx.lineWidth = 1.6; ctx.strokeStyle = isDark() ? rgb(mix(c, WHITE, 0.55)) : d.color; ctx.beginPath(); ctx.arc(x, y, (d.ring ? 10 : 5.5) + 10 * easeOut(t), 0, Math.PI * 2); ctx.stroke(); ctx.globalCompositeOperation = 'source-over'; }
  };

  // One frame for the run in its current state. `now` is performance.now(); a final / crossfade run always draws the finished picture.
  const draw = (r, now) => {
    if (!ctx) return;
    const t0 = performance.now();
    clear(); project(r);
    if (r.phase === 'preview') r.dots.forEach((d) => drawDot(d, null));
    else {
      const u = r.final ? 1 : clamp((now - r.t0) / r.total); const h = ease(u) * r.L; const simple = r.contrast;
      if (!simple) halo(r, 0, h);
      core(r, 0, h);
      if (!simple && r.phase === 'running') { tail(r, h); headGlow(r, h); }
      for (const ring of [false, true]) r.dots.forEach((d) => { if (d.ring === ring) { const rc = dotReach(d.d, r.L); drawDot(d, u >= rc ? (u - rc) * r.total : null, simple); } });
    }
    ctx.globalAlpha = 1;
    stats.frames++; if (stats.drawMs.length < 2000) stats.drawMs.push(performance.now() - t0);
  };
  const safeDraw = (r) => { try { draw(r, performance.now()); } catch { finish(r, true); } };

  // ---------- lifecycle ----------
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const teardown = (keepCanvas, result = 'cancelled') => {
    tok++; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    timers.forEach(clearTimeout); timers = []; offs.forEach((f) => f()); offs = [];
    if (run) { run.resolve?.(result); run = null; }
    if (!keepCanvas) removeCanvas();
  };
  const attach = (r) => {
    const redraw = () => { if (run === r) safeDraw(r); };
    const m = (type, fn) => { map.on(type, fn); offs.push(() => map.off(type, fn)); };
    m('move', redraw); m('resize', redraw); m('style.load', redraw);
    const d = (t, type, fn) => { t?.addEventListener?.(type, fn); offs.push(() => t?.removeEventListener?.(type, fn)); };
    d(globalThis, 'resize', redraw); d(globalThis, 'orientationchange', redraw);
    if (r.phase !== 'running') return;
    m('movestart', (e) => { if (e?.originalEvent) finish(r); }); // a finger or wheel: complete at once, never fight it
    d(map.getContainer?.(), 'wheel', () => finish(r)); d(map.getContainer?.(), 'pointerdown', () => finish(r)); // before MapLibre's own movestart threshold
    d(map.getCanvas?.(), 'webglcontextlost', () => finish(r)); // canvas stays opaque until the layers render after the restore (or the safety net)
    d(globalThis.document, 'visibilitychange', () => { if (globalThis.document.hidden) finish(r, true); });
    try { const q = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'); if (q) { const f = () => { if (q.matches) finish(r); }; q.addEventListener?.('change', f); offs.push(() => q.removeEventListener?.('change', f)); } } catch { /* no matchMedia */ }
  };
  const fadeOut = (r, myTok, instant) => {
    if (myTok !== tok || run !== r) return;
    if (!cv || instant) { teardown(false, 'done'); return; }
    cv.style.transition = `opacity ${fadeMs}ms linear`; cv.style.opacity = '0';
    later(() => { if (myTok === tok) teardown(false, 'done'); }, fadeMs + 40);
  };
  // Ends a running reveal: the finished picture on the canvas, real layers on, then the canvas fades. `instant`: no fade.
  function finish(r, instant = false) {
    if (run !== r || r.finishing) return;
    r.finishing = true; if (raf) { cancelAnimationFrame(raf); raf = 0; } timers.forEach(clearTimeout); timers = [];
    r.final = true; const myTok = tok;
    if (ctx) { try { draw(r, performance.now()); } catch { instant = true; } }
    let waited = Promise.resolve();
    try { waited = Promise.resolve(onHandover?.()); } catch { /* handover failed: still end cleanly */ }
    let t = 0;
    Promise.race([waited.catch(() => {}), new Promise((res) => { t = setTimeout(res, handoverMaxMs); })]).then(() => { clearTimeout(t); if (holdMs) later(() => fadeOut(r, myTok, instant), holdMs); else fadeOut(r, myTok, instant); });
    if (instant) { const keep = r; later(() => { if (run === keep) teardown(false, 'done'); }, 170); } // hidden tab: nothing is visible, drop the canvas
  }

  return {
    stats,
    get active() { return Boolean(cv); },
    get state() { return run?.phase ?? 'idle'; },
    preview({ dots } = {}) {
      if (destroyed || reduced()) return;
      teardown(true);
      if (!ensureCanvas()) return;
      const r = { phase: 'preview', legs: [], L: 0, kPx: 1, dots: buildDots(dots, []) };
      run = r; attach(r); safeDraw(r);
    },
    start({ lines, dots } = {}) {
      if (destroyed) return Promise.resolve('cancelled');
      teardown(true);
      const { legs, L } = buildLegs(lines);
      const end = () => { removeCanvas(); try { return Promise.resolve(onHandover?.()).then(() => 'done', () => 'done'); } catch { return Promise.resolve('done'); } };
      if (!legs.length || reduced() || !ensureCanvas()) return end();
      const r = { phase: 'running', legs, L, kPx: 1, dots: buildDots(dots, legs), t0: performance.now(), total: Math.max(1, durationMs()), contrast: contrast(), final: false };
      try { project(r); if (!onScreen(r)) return end(); } catch { return end(); }
      const p = new Promise((res) => { r.resolve = res; });
      run = r; attach(r);
      const tick = () => { raf = 0; if (run !== r || r.finishing) return; safeDraw(r); if (performance.now() - r.t0 >= r.total) finish(r); else raf = requestAnimationFrame(tick); };
      safeDraw(r); raf = requestAnimationFrame(tick);
      later(() => finish(r), r.total + 40); // hard timeout: a stalled rAF must not leave the route unrevealed
      return p;
    },
    crossfade(oldLines, commit) {
      const apply = () => { try { return Promise.resolve(commit?.()); } catch { return Promise.resolve(); } };
      if (destroyed || reduced() || (run && run.phase === 'running')) return apply();
      teardown(true);
      const { legs, L } = buildLegs(oldLines);
      if (!legs.length || !ensureCanvas()) { removeCanvas(); return apply(); }
      const r = { phase: 'xfade', legs, L, kPx: 1, dots: [], final: true, contrast: true }; run = r; attach(r);
      const myTok = tok; safeDraw(r);
      return new Promise((res) => {
        r.resolve = res; let t = 0;
        Promise.race([apply(), new Promise((x) => { t = setTimeout(x, handoverMaxMs); })]).then(() => { clearTimeout(t); fadeOut(r, myTok, false); });
      });
    },
    cancel() { if (!destroyed) teardown(false); },
    destroy() { destroyed = true; teardown(false); },
  };
}
