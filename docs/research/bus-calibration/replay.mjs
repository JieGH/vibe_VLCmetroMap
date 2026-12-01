// The REAL estimateBus over every recorded bus, as the app runs it (memory, hold, gate), no GPS given. today, and with the candidate formula patched
// in memory. usage: node replay.mjs samples.json
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const D = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, process.argv[2] ?? 'samples.json')));
const src = execFileSync('git', ['show', 'e65e5be:src/services/journeyPlanner/busPosition.js'], { cwd: import.meta.dirname, encoding: 'utf8' }); // before the change
const old = 'const search = alongAt(route, atBoard - left);';
if (!src.includes(old)) throw new Error('formula not found: busPosition.js changed');
const variant = async (formula) => {
  const tmp = path.join(process.env.TMPDIR ?? '/tmp', `bp-${process.pid}-${Math.abs([...formula].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7))}.mjs`);
  fs.writeFileSync(tmp, src.replace(old, `const search = Math.max(0, board - left * 60 * (${formula}));`));
  const mod = await import(tmp); fs.unlinkSync(tmp);
  return mod.estimateBus;
};
// average timetable speed of the route in m/s
const AVG = '((route.anchors.at(-1)[0] - route.anchors[0][0]) / (60 * (route.anchors.at(-1)[1] - route.anchors[0][1])))';
const list = [['today', await variant('(left ? (board - alongAt(route, atBoard - left)) / (left * 60) : 0)')]];
for (const k of [0.81, 0.82, 0.83, 0.84]) list.push([`avg*${k}`, await variant(`${k} * ${AVG}`)]);
const TT = '(left ? (board - alongAt(route, atBoard - left)) / (left * 60) : 0)';
for (const k of [0.72, 0.76, 0.8, 0.84]) list.push([`half avg half tt *${k}`, await variant(`${k} * (${TT} + ${AVG}) / 2`)]);
for (const k of [0.72, 0.76, 0.8, 0.84]) list.push([`tt*${k} time`, await variant(`(left ? (board - alongAt(route, atBoard - ${k} * left)) / (left * 60) : 0)`)]);
list.push(['mix0.1/3.3', await variant(`0.1 * ${TT} + 0.9 * 3.3`)], ['mix0.1/3.5', await variant(`0.1 * ${TT} + 0.9 * 3.5`)]);
for (const w of [0, 0.1]) for (const v of [3.3, 3.5]) for (const k of [0.6, 0.65, 0.7, 0.75, 0.8]) list.push([`max w${w} ${v} ${k}avg`, await variant(`${w} * ${TT} + ${1 - w} * Math.max(${v}, ${k} * ${AVG})`)]);
const q = (v, p) => [...v].sort((a, b) => a - b)[Math.floor(p * (v.length - 1))];
for (const [name, est] of list) {
  const e = []; let steps = 0; let held = 0; let none = 0;
  D.passes.forEach((p, i) => {
    const route = { anchors: p.anchors, boardAlong: p.S, stops: p.stops.map((along) => ({ along })) };
    const own = new Map(D.samples.filter((s) => s.p === i).map((s) => [s.t, s]));
    let prev = null;
    const ts = [...own.keys()]; for (let t = p.series[0][0]; t <= p.T; t += 5) ts.push(t);
    for (const t of [...new Set(ts)].sort((a, b) => a - b)) {
      const rows = p.series.filter((r) => r[0] <= t).map(([s, g]) => ({ seenMs: s * 1000, targetMs: g * 1000 }));
      if (!rows.length) continue;
      prev = est({ route, departure: { id: i, scheduledMs: null }, rows, fixes: [], nowMs: t * 1000, prev });
      if (prev.along != null) { steps += 1; if (prev.held) held += 1; }
      const s = own.get(t);
      if (!s || s.dist <= 0) continue;
      if (prev.along == null) { none += 1; continue; }
      e.push([s.left, prev.along - s.a, s.line]);
    }
  });
  const band = (a, b) => { const v = e.filter(([l]) => l > a * 60 && l <= b * 60).map((x) => Math.abs(x[1])); return `${a}-${b}: ${Math.round(q(v, 0.5))}/${Math.round(q(v, 0.8))}`; };
  const ab = e.map((x) => Math.abs(x[1])); const near = e.filter(([l]) => l <= 300);
  console.log(name.padEnd(22), `n ${e.length} no dot ${none} | median ${Math.round(q(ab, 0.5))} p80 ${Math.round(q(ab, 0.8))} bias ${Math.round(q(e.map((x) => x[1]), 0.5))} | ${[[0, 2], [2, 5], [5, 10], [10, 15]].map((x) => band(...x)).join('  ')} | <=5min in 300: ${Math.round((100 * near.filter((x) => Math.abs(x[1]) <= 300).length) / near.length)}% | ahead >300 m ${Math.round((100 * e.filter((x) => x[1] > 300).length) / e.length)}% | 23: ${(() => { const v = e.filter((x) => x[2] === '23').map((x) => Math.abs(x[1])); return v.length ? Math.round(q(v, 0.5)) : '-'; })()} | worst line ${(() => { const r = [...new Set(e.map((x) => x[2]))].map((l) => [l, Math.round(q(e.filter((x) => x[2] === l).map((x) => Math.abs(x[1])), 0.5))]).sort((x, y) => y[1] - x[1])[0]; return r.join(' '); })()} | held ${Math.round((100 * held) / steps)}%`);
}
