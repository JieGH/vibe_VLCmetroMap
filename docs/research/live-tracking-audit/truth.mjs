// Case 5, with a truth: a GPS pick is followed snapshot to snapshot until it passes the stop. Which live row of that answer did it turn out to be?
import { answers, snapshots, app, hms } from './sim.mjs';
import { json, timetables } from './app.mjs';
let picks = 0; let known = 0; let wrong = 0; const ex = []; const errs = []; const per = {};
for (const rec of [json('docs/research/bus-position/capture-2026-11-30.json'), json('docs/research/live-tracking-audit/records.json')]) {
  const snaps = snapshots(rec);
  for (const d of timetables()) for (const stop of new Set(rec.sae.map((r) => (Array.isArray(r) ? r[1] : r.s)))) {
    const ans = answers(rec, stop); if (ans.length < 4) continue;
    for (const h of new Set(d.patterns.map((p) => p.h))) {
      const p = d.patterns.find((q) => q.h === h && q.s.split(' ').slice(0, -1).includes(stop)); if (!p) continue;
      const s = p.s.split(' '); const route = await app.loadBusRoute({ stopIds: s.slice(s.indexOf(stop), s.indexOf(stop) + 2) }, { line: d.line, headsign: h, atMin: null }); if (!route) continue;
      const series = snaps.map((sn) => { const fe = sn.f.map((f) => f[2]).sort((x, y) => x - y); const off = fe[fe.length >> 1] - sn.t > 1.8e6 ? 3.6e6 : 0; return { t: sn.t, fixes: app.fixesOnRoute(route, sn.f.filter((f) => f[0] === d.line).map((f) => ({ trayecto: f[1], lonLat: [f[3], f[4]], fixTimeMs: Math.min(f[2] - off, sn.t) }))) }; }).filter((x) => x.fixes.length);
      const arrival = (fix, k) => { let cur = fix; for (let i = k + 1; i < series.length; i += 1) { const c = series[i].fixes.filter((f) => f.fixTimeMs >= cur.fixTimeMs && f.along - cur.along > -60 && f.along - cur.along <= 100 + 18 * (f.fixTimeMs - cur.fixTimeMs) / 1000); if (!c.length) continue; const n = c.sort((a, b) => a.along - b.along)[0]; if (c.length > 1 && c[1].along - n.along < 150) return null; if (n.along >= route.boardAlong - 10 && cur.along < route.boardAlong - 10) return cur.fixTimeMs + (n.fixTimeMs - cur.fixTimeMs) * (route.boardAlong - cur.along) / (n.along - cur.along); cur = n; } return null; };
      for (const a of ans) {
        const rows = a.rows.filter((r) => r[0] === d.line && app.sameTerminus(r[1], h, d.line)).map((r) => app.calculateDueSeconds(r[2], '', new Date(a.t)).dueSeconds).filter((x) => x != null).map((x) => a.t + x * 1000);
        const k = series.findLastIndex((x) => x.t <= a.t); if (k < 0 || !rows.length) continue;
        rows.forEach((target, i) => { const e = app.estimateBus({ route, departure: { id: 'x' }, rows: [{ seenMs: a.t, targetMs: target }], fixes: series[k].fixes, nowMs: a.t, prev: null }); if (e.source !== 'gps') return; picks += 1;
          const f = series[k].fixes.find((x) => x.along === e.gpsRef); const at = arrival(f, k); if (at == null) return; known += 1; const P = (per[d.line] ??= { known: 0, wrong: 0 }); P.known += 1; errs.push((at - target) / 60000);
          const best = rows.reduce((m, x, j) => (Math.abs(x - at) < Math.abs(rows[m] - at) ? j : m), 0);
          if (best !== i) { wrong += 1; P.wrong += 1; ex.push(`${d.line}>${h}@${stop} ${hms(a.t)} row ${((target - a.t) / 60000).toFixed(1)} min, other ${((rows[best] - a.t) / 60000).toFixed(1)}, the GPS bus passed in ${((at - a.t) / 60000).toFixed(1)}`); } });
      }
    }
  }
}
errs.sort((a, b) => a - b);
console.log({ picks, known, 'turned out to be another row of the answer': wrong, 'median (passed - promised) min': errs[errs.length >> 1]?.toFixed(2), p10: errs[Math.floor(errs.length * 0.1)]?.toFixed(2), p90: errs[Math.floor(errs.length * 0.9)]?.toFixed(2) }); console.log(per); console.log(ex.slice(0, 25).join('\n'));
await app.close();
