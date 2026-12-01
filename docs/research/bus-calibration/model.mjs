// Models that turn a countdown (seconds left at the boarding stop) into metres left, for a bus with no GPS. Every fitted model is scored
// leave-one-line-out: the line under test never takes part in its own fit, as a line without GPS cannot.
// usage: node model.mjs samples.json
import fs from 'node:fs';
import path from 'node:path';

const D = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, process.argv[2] ?? 'samples.json'), 'utf8'));
const med = (v) => q(v, 0.5);
const q = (v, p) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))];
const interp = (x, xs, ys) => {
  if (x <= xs[0]) return ys[0];
  if (x >= xs.at(-1)) return ys.at(-1);
  let i = 1; while (xs[i] < x) i += 1;
  return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1)) * (ys[i] - ys[i - 1]);
};
const A = (s) => D.passes[s.p].anchors;
const S = (s) => D.passes[s.p].S;
const ttMin = (s, along) => interp(along, A(s).map((a) => a[0]), A(s).map((a) => a[1]));
const ttAlong = (s, min) => interp(min, A(s).map((a) => a[1]), A(s).map((a) => a[0]));
// metres left when the stop is `sec` timetable seconds away
const ttDist = (s, sec) => S(s) - ttAlong(s, ttMin(s, S(s)) - Math.max(0, sec) / 60);

const all = D.samples.filter((s) => s.left > -20 && s.left <= 900 && ttMin(s, S(s)) - s.left / 60 >= A(s)[0][1] && s.dist > 0);
const lines = [...new Set(all.map((s) => s.line))];
// the same weight for every bus: many samples of one slow bus are not many buses
const n = {}; for (const s of all) n[s.p] = (n[s.p] ?? 0) + 1;

const BAND = [[0, 2], [2, 5], [5, 10], [10, 15]];
const row = (name, e, v) => {
  const ab = e.map(Math.abs);
  return `${name.padEnd(34)} n=${String(v.length).padStart(5)}  med|e| ${String(Math.round(med(ab))).padStart(4)}  p80 ${String(Math.round(q(ab, 0.8))).padStart(5)}  bias ${String(Math.round(med(e))).padStart(5)}  <=300m ${(100 * ab.filter((x) => x <= 300).length / ab.length).toFixed(0)}%`;
};
// error: + = drawn ahead of the bus (closer to the stop)
const score = (name, f, v = all) => {
  const e = v.map((s) => s.dist - Math.min(S(s), Math.max(0, f(s))));
  const near = v.map((s, i) => [s, e[i]]).filter(([s]) => s.left <= 300);
  console.log(row(name, e, v));
  console.log('   ', BAND.map(([a, b]) => { const w = v.map((s, i) => [s, Math.abs(e[i])]).filter(([s]) => s.left > a * 60 && s.left <= b * 60).map((x) => x[1]); return w.length ? `${a}-${b}min ${Math.round(med(w))}/${Math.round(q(w, 0.8))} (n${w.length})` : ''; }).join('  '), ` <=5min in 300m: ${(100 * near.filter((x) => Math.abs(x[1]) <= 300).length / near.length).toFixed(0)}%`);
  return e;
};

// ---- fits, all by median absolute error with equal weight per bus
const wmae = (v, f) => v.reduce((t, s) => t + Math.abs(s.dist - Math.min(S(s), Math.max(0, f(s)))) / n[s.p], 0);
const grid = (v, ps, f) => ps.reduce((b, p) => { const c = wmae(v, (s) => f(s, p)); return !b || c < b.c ? { p, c } : b; }, null).p;
const loo = (fit, f) => { const m = {}; for (const l of lines) m[l] = fit(all.filter((s) => s.line !== l)); return { f: (s) => f(s, m[s.line]), m }; };
const range = (a, b, d) => Array.from({ length: Math.round((b - a) / d) + 1 }, (_, i) => a + i * d);

console.log(`${all.length} samples, ${new Set(all.map((s) => s.p)).size} bus passes, ${lines.length} lines: ${lines.join(' ')}`);
console.log('\n-- what goes wrong: the countdown or the map?');
score('today: countdown, timetable map', (s) => ttDist(s, s.left));
score('perfect countdown, timetable map', (s) => ttDist(s, s.real));
const bySec = [[0, 60], [60, 120], [120, 300], [300, 600], [600, 900]];
for (const [a, b] of bySec) {
  const v = all.filter((s) => s.left > a && s.left <= b);
  if (v.length) console.log(`countdown ${a}-${b} s: n=${v.length} real-left median ${Math.round(med(v.map((s) => s.real - s.left)))} s, |err| med ${Math.round(med(v.map((s) => Math.abs(s.real - s.left))))} p80 ${Math.round(q(v.map((s) => Math.abs(s.real - s.left)), 0.8))}; real seconds / timetable seconds for the metres left: ${med(v.map((s) => s.real / Math.max(20, 60 * (ttMin(s, S(s)) - ttMin(s, s.a))))).toFixed(2)}; speed ${med(v.map((s) => 3.6 * s.dist / s.real)).toFixed(1)} km/h`);
}
const spd = (v) => med(v.map((s) => s.dist / Math.max(20, s.left)));

console.log('\n-- models');
const M = {};
M.scale = loo((v) => grid(v, range(0.5, 1.2, 0.02), (s, k) => ttDist(s, k * s.left)), (s, k) => ttDist(s, k * s.left));
M.scaleOff = loo((v) => grid(v, range(0.5, 1.1, 0.05).flatMap((k) => range(-60, 60, 10).map((o) => [k, o])), (s, [k, o]) => ttDist(s, k * s.left + o)), (s, [k, o]) => ttDist(s, k * s.left + o));
M.speed = loo((v) => grid(v, range(2, 7, 0.1), (s, k) => k * s.left), (s, k) => k * s.left);
M.speedOff = loo((v) => grid(v, range(2, 6, 0.2).flatMap((k) => range(-100, 250, 25).map((o) => [k, o])), (s, [k, o]) => k * s.left + o), (s, [k, o]) => k * s.left + o);
M.mix = loo((v) => { const k = grid(v, range(2, 7, 0.1), (s, x) => x * s.left); const w = grid(v, range(0, 1, 0.1), (s, x) => x * ttDist(s, s.left) + (1 - x) * k * s.left); return [k, w]; }, (s, [k, w]) => w * ttDist(s, s.left) + (1 - w) * k * s.left);
// the timetable's average speed over the whole route instead of its own minute-by-minute shape
const lineSpeed = (s) => (A(s).at(-1)[0] - A(s)[0][0]) / (60 * (A(s).at(-1)[1] - A(s)[0][1]));
M.lineAvg = loo((v) => grid(v, range(0.5, 1.4, 0.02), (s, k) => k * lineSpeed(s) * s.left), (s, k) => k * lineSpeed(s) * s.left);
for (const [k, m] of Object.entries(M)) { const p = Object.values(m.m).map((x) => [].concat(x).map((y) => +y.toFixed(2)).join('/')); score(`${k} [${[...new Set(p)].slice(0, 4).join(' ')}]`, m.f); }

// the countdown corrected first (what the feed's minutes really mean), then the map
const clock = (v, f) => { const b = range(0.6, 1.1, 0.02).flatMap((k) => range(-80, 40, 10).map((o) => [k, o])); return b.reduce((m, p) => { const c = v.reduce((t, s) => t + Math.abs(s.real - Math.max(0, p[0] * s.left + p[1])) / n[s.p], 0); return !m || c < m.c ? { p, c } : m; }, null).p; };
const ck = {}; for (const l of lines) ck[l] = clock(all.filter((s) => s.line !== l));
const fixed = (s) => Math.max(0, ck[s.line][0] * s.left + ck[s.line][1]);
console.log('\n-- countdown corrected first: real = k * shown + o', JSON.stringify([...new Set(Object.values(ck).map((x) => x.map((y) => +y.toFixed(2)).join('/')))]));
score('corrected clock, timetable map', (s) => ttDist(s, fixed(s)));
score('corrected clock, line average', (s) => lineSpeed(s) * fixed(s));
score('minus 30 s only, timetable map', (s) => ttDist(s, s.left - 30));
const cs = loo((v) => grid(v, range(2, 8, 0.1), (s, k) => k * fixed(s)), (s, k) => k * fixed(s));
score('corrected clock, one speed', cs.f);
const mx = loo((v) => grid(v, range(0, 1, 0.1), (s, w) => w * ttDist(s, fixed(s)) + (1 - w) * cs.m[s.line] * fixed(s)), (s, w) => w * ttDist(s, fixed(s)) + (1 - w) * cs.m[s.line] * fixed(s));
score(`corrected clock, blend [${[...new Set(Object.values(mx.m).map((x) => x.toFixed(1)))]}]`, mx.f);
score('perfect clock, one speed', loo((v) => grid(v, range(2, 8, 0.1), (s, k) => k * s.real), (s, k) => k * s.real).f);

// ---- borrowed street speed: what the GPS buses of OTHER lines did on the same street, same way (150 m cells, 8 headings)
const KX = 85900; const KY = 110540;
const cell = (x, y, h) => `${Math.floor(x / 150)}|${Math.floor(y / 150)}|${h}`;
const head = (dx, dy) => Math.round((Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
const cells = new Map(); // cell -> line -> [metres, seconds]
const done = new Set();
for (const t of D.legs) {
  for (let i = 1; i < t.f.length; i += 1) {
    const [p, r] = [t.f[i - 1], t.f[i]];
    const id = `${t.d}|${t.line}|${p}`; if (done.has(id)) continue; done.add(id); // the same fix on two variants of a route
    const dx = (r[2] - p[2]) * KX; const dy = (r[3] - p[3]) * KY; const dm = Math.max(0, r[1] - p[1]);
    const h = dm > 20 ? head(dx, dy) : null;
    const hh = h ?? (i > 1 ? head((p[2] - t.f[i - 2][2]) * KX, (p[3] - t.f[i - 2][3]) * KY) : null);
    if (hh == null) continue;
    const k = Math.max(1, Math.ceil(dm / 50));
    for (let j = 0; j < k; j += 1) {
      const c = cell(p[2] * KX + (dx * (j + 0.5)) / k, p[3] * KY + (dy * (j + 0.5)) / k, hh);
      if (!cells.has(c)) cells.set(c, {});
      const e = (cells.get(c)[t.line] ??= [0, 0]); e[0] += dm / k; e[1] += (r[0] - p[0]) / k;
    }
  }
}
let hit = 0; let asked = 0;
const walk = (s, sec, G, own) => {
  const pts = D.geo[D.passes[s.p].geo]; let left = sec; let along = S(s);
  while (along > 0 && left > 0) {
    const i = Math.min(pts.length - 1, Math.max(1, Math.ceil(along / 50)));
    const [a, b] = [pts[i - 1], pts[i]];
    const h = head((b[0] - a[0]) * KX, (b[1] - a[1]) * KY);
    let m = 0; let t = 0;
    for (const [l, e] of Object.entries(cells.get(cell(((a[0] + b[0]) / 2) * KX, ((a[1] + b[1]) / 2) * KY, h)) ?? {})) if (own ? l === s.line : l !== s.line) { m += e[0]; t += e[1]; }
    asked += 1; if (t >= 120) hit += 1;
    const v = Math.max(1, (m + G * 180) / (t + 180)); // 3 minutes of the overall speed as the prior
    const step = Math.min(50, along); left -= step / v; along -= step;
    if (left < 0) along += -left * v;
  }
  return S(s) - along;
};
console.log('\n-- borrowed street speed');
score('corrected clock, street speed', (s) => walk(s, fixed(s), cs.m[s.line], false));
console.log(`    street cells with 2 min or more of GPS from another line: ${Math.round((100 * hit) / asked)}%`);
score('perfect clock, street speed', (s) => walk(s, s.real, cs.m[s.line], false));
score('corrected clock, OWN line GPS (in-sample)', (s) => walk(s, fixed(s), cs.m[s.line], true));

console.log('\n-- lines: med|e| / p80 today, and with the corrected clock and the blend');
for (const l of lines) { const v = all.filter((s) => s.line === l); if (v.length < 15) continue; const f = (g) => { const e = v.map((s) => Math.abs(s.dist - Math.min(S(s), Math.max(0, g(s))))); return `${Math.round(med(e))}/${Math.round(q(e, 0.8))}`; }; console.log(l.padStart(3), `n=${v.length} buses=${new Set(v.map((s) => s.p)).size}`, f((s) => ttDist(s, s.left)), '->', f(mx.f)); }

console.log('\n-- error of the result itself: today against the blend (M.mix), leave-one-line-out');
const errs = (f) => all.map((s) => Math.abs(s.dist - Math.min(S(s), Math.max(0, f(s)))));
const [e0, e1] = [errs((s) => ttDist(s, s.left)), errs(M.mix.f)];
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
for (const unit of ['p', 'line']) { // resample whole buses, then whole lines: samples of one bus are not independent
  const g = {}; all.forEach((s, i) => (g[s[unit]] ??= []).push(i)); const ks = Object.keys(g);
  const B = Array.from({ length: 400 }, () => { const idx = ks.flatMap(() => g[ks[Math.floor(rnd() * ks.length)]]); const [a, b] = [idx.map((i) => e0[i]), idx.map((i) => e1[i])]; const nr = idx.filter((i) => all[i].left <= 300); const w = (e) => (100 * nr.filter((i) => e[i] <= 300).length) / nr.length; return [med(a), med(b), med(a) - med(b), w(e0), w(e1)]; });
  console.log(unit === 'p' ? 'by bus ' : 'by line', ['today med', 'blend med', 'gain', 'today <=5min in 300', 'blend'].map((nm, j) => `${nm} ${Math.round(q(B.map((x) => x[j]), 0.025))}..${Math.round(q(B.map((x) => x[j]), 0.975))}`).join(' | '));
}
const per = (key) => { const g = {}; all.forEach((s, i) => (g[s[key]] ??= []).push(i)); return Object.values(g).map((ix) => [med(ix.map((i) => e0[i])), med(ix.map((i) => e1[i]))]); };
for (const key of ['p', 'line']) { const v = per(key); console.log(`${key === 'p' ? 'buses' : 'lines'} better with the blend: ${v.filter(([a, b]) => b < a).length} of ${v.length}`); }
// fit on the first half of the recording, score on the second (and the reverse): another time, not another line
const mid = med(all.map((s) => s.t));
for (const [nm, tr, te] of [['fit first half, test second', (s) => s.t <= mid, (s) => s.t > mid], ['fit second half, test first', (s) => s.t > mid, (s) => s.t <= mid]]) {
  const v = all.filter(tr); const k = grid(v, range(2, 7, 0.1), (s, x) => x * s.left); const w = grid(v, range(0, 1, 0.1), (s, x) => x * ttDist(s, s.left) + (1 - x) * k * s.left);
  score(`${nm} [${k.toFixed(1)} m/s, w ${w.toFixed(1)}]`, (s) => w * ttDist(s, s.left) + (1 - w) * k * s.left, all.filter(te)); score('  today on the same', (s) => ttDist(s, s.left), all.filter(te));
}
