// Timetable speed (m/s) of every line by longest pattern: lines seen in GPS against the rest. usage: node lines.mjs
import { load, timetables, json } from '../live-tracking-audit/app.mjs';
const M = await load(['/src/services/journeyPlanner/busRoute.js']);
const gps = new Set(json('docs/research/bus-calibration/capture-2026-12-01-evening.json').gps.flatMap((g) => (g.f ?? []).map((r) => String(r[0]).trim())));
const out = { gps: [], rest: [] };
for (const d of timetables()) for (const h of new Set(d.patterns.map((p) => p.h))) {
  const p = d.patterns.filter((x) => x.h === h).sort((a, b) => b.s.length - a.s.length)[0]; const s = p.s.split(' ');
  const r = await M.loadBusRoute({ stopIds: [s[0], s.at(-1)] }, { line: d.line, headsign: h, atMin: 1080 });
  if (!r) { console.log('no route', d.line, h); continue; }
  const a = r.anchors; out[gps.has(d.line) ? 'gps' : 'rest'].push([d.line, +((a.at(-1)[0] - a[0][0]) / 60 / (a.at(-1)[1] - a[0][1])).toFixed(2), a[0].length && Math.round(a.at(-1)[0] / 100) / 10]);
}
for (const k of ['gps', 'rest']) console.log(k, out[k].sort((x, y) => x[1] - y[1]).map(([l, v, km]) => `${l}:${v}(${km}km)`).join(' '));
M.close();
