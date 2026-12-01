// Case 5: is the GPS bus drawn for a departure really another row's bus? For each tick with a GPS pick: the search place of every
// live row of that line and name at the stop; the fix is "another row's" when another row's search place is at least 150 m nearer to the (moved-on) pick.
import { answers, snapshots, app } from './sim.mjs';
import { json, timetables } from './app.mjs';
const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; if (x >= xs.at(-1)) return ys.at(-1); let i = 1; while (xs[i] < x) i += 1; return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1)) * (ys[i] - ys[i - 1]); };
let gps = 0; let other = 0; let shared = 0; const per = {};
for (const rec of [json('docs/research/bus-position/capture-2026-11-30.json'), json('docs/research/live-tracking-audit/records.json')]) {
  const snaps = snapshots(rec);
  for (const d of timetables()) for (const stop of new Set(rec.sae.map((r) => (Array.isArray(r) ? r[1] : r.s)))) {
    const ans = answers(rec, stop); if (ans.length < 4) continue;
    for (const h of new Set(d.patterns.map((p) => p.h))) {
      const p = d.patterns.find((q) => q.h === h && q.s.split(' ').slice(0, -1).includes(stop)); if (!p) continue;
      const s = p.s.split(' '); const route = await app.loadBusRoute({ stopIds: s.slice(s.indexOf(stop), s.indexOf(stop) + 2) }, { line: d.line, headsign: h, atMin: null }); if (!route) continue;
      const A = route.anchors; const search = (left) => interp(interp(route.boardAlong, A.map((a) => a[0]), A.map((a) => a[1])) - left, A.map((a) => a[1]), A.map((a) => a[0]));
      for (const a of ans) {
        const rows = a.rows.filter((r) => r[0] === d.line && app.sameTerminus(r[1], h, d.line)).map((r) => app.calculateDueSeconds(r[2], '', new Date(a.t)).dueSeconds).filter((x) => x != null);
        const sn = snaps.findLast((x) => x.t <= a.t); if (!sn || rows.length < 2) continue;
        const fe = sn.f.map((f) => f[2]).sort((x, y) => x - y); const off = fe[fe.length >> 1] - sn.t > 1.8e6 ? 3.6e6 : 0;
        const fixes = app.fixesOnRoute(route, sn.f.filter((f) => f[0] === d.line).map((f) => ({ trayecto: f[1], lonLat: [f[3], f[4]], fixTimeMs: Math.min(f[2] - off, sn.t) })));
        const picks = rows.map((due) => app.estimateBus({ route, departure: { id: 'x' }, rows: [{ seenMs: a.t, targetMs: a.t + due * 1000 }], fixes, nowMs: a.t, prev: null })).map((e) => (e.source === 'gps' ? e : null));
        picks.forEach((e, i) => { if (!e) return; gps += 1; const P = (per[d.line] ??= [0, 0, 0]); P[0] += 1;
          const own = Math.abs(search(rows[i] / 60) - e.along);
          if (rows.some((x, k) => k !== i && Math.abs(search(x / 60) - e.along) + 150 < own)) { other += 1; P[1] += 1; }
          if (picks.some((q, k) => k < i && q && q.gpsRef === e.gpsRef)) { shared += 1; P[2] += 1; } });
      }
    }
  }
}
console.log({ 'fresh GPS picks': gps, 'another row fits the fix better by 150 m or more': other, 'the same fix drawn for two rows of one answer': shared }); console.log(per);
await app.close();
