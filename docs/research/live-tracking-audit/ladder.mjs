// Every departure of the recordings through the real estimateBus, 1 tick per 5 s: the source used, and why GPS was not.
// Also: is the drawn place ahead of the GPS bus (a held dot), and the effect of each gate.
import { answers, snapshots, whyNoGps, app } from './sim.mjs';
import { json, timetables } from './app.mjs';
const recs = { old: json('docs/research/bus-position/capture-2026-11-30.json'), today: json('docs/research/live-tracking-audit/records.json') };
const total = {}; const why = {}; const perLine = {}; let jumps = 0; let blocked = 0; let runs = 0; const wrongFix = {};
for (const [name, rec] of Object.entries(recs)) {
  const snaps = snapshots(rec);
  const stops = [...new Set(rec.sae.map((r) => (Array.isArray(r) ? r[1] : r.s)))];
  for (const d of timetables()) for (const stop of stops) {
    const ans = answers(rec, stop); if (ans.length < 4) continue;
    for (const h of new Set(d.patterns.map((p) => p.h))) {
      const p = d.patterns.find((q) => q.h === h && q.s.split(' ').slice(0, -1).includes(stop)); if (!p) continue;
      const s = p.s.split(' '); const b = s.indexOf(stop);
      const rows = ans.map((a) => a.rows.filter((r) => r[0] === d.line && app.sameTerminus(r[1], h, d.line)).map((r) => ({ seenMs: a.t, due: app.calculateDueSeconds(r[2], r[3] ?? '', new Date(a.t)).dueSeconds })).filter((r) => r.due != null).map((r) => ({ seenMs: r.seenMs, targetMs: r.seenMs + r.due * 1000 })));
      // tracks: nearest target within 150 s
      const tracks = []; let open = [];
      for (const ro of rows) { const next = []; for (const r of ro) { const t = open.filter((x) => !next.includes(x)).map((x) => [Math.abs(x.at(-1).targetMs - r.targetMs), x]).sort((x, y) => x[0] - y[0])[0]; const k = t && t[0] <= 150000 ? t[1] : []; if (!k.length) tracks.push(k); k.push(r); next.push(k); } open = next; }
      const long = tracks.filter((t) => t.length >= 4); if (!long.length) continue;
      const route = await app.loadBusRoute({ stopIds: s.slice(b, b + 2) }, { line: d.line, headsign: h, atMin: null }); if (!route) continue;
      for (const t of long) {
        runs += 1; let est = null; let flips = 0; let was = null; let jumped = false;
        for (let now = t[0].seenMs; now <= t.at(-1).seenMs + 20000; now += 5000) {
          const sn = snaps.findLast((x) => x.t <= now);
          const fecha = (sn?.f ?? []).map((f) => f[2]).sort((x, y) => x - y); const off = fecha.length && fecha[fecha.length >> 1] - sn.t > 1.8e6 ? 3.6e6 : 0;
          const gps = (sn?.f ?? []).filter((f) => f[0] === d.line).map((f) => ({ trayecto: f[1], lonLat: [f[3], f[4]], fixTimeMs: Math.min(f[2] - off, sn.t) }));
          const fixes = app.fixesOnRoute(route, gps);
          const rs = t.filter((r) => r.seenMs <= now); const furthest = est?.maxAlong ?? null;
          const before = est;
          est = app.estimateBus({ route, departure: { id: 'x' }, rows: rs, fixes, nowMs: now, prev: est });
          if (before?.source === 'gps' && est.source === 'arrival' && est.along - before.along > 400) { jumps += 1; jumped = true; }
          const key = est.source; total[key] = (total[key] ?? 0) + 1;
          const L = (perLine[d.line] ??= { gps: 0, arrival: 0, none: 0, last: 0, flips: 0, runs: 0 }); L[key] = (L[key] ?? 0) + 1;
          if (was && (was === 'gps') !== (key === 'gps')) flips += 1; was = key;
          if (key === 'gps') why.gps = (why.gps ?? 0) + 1;
          else if (now - rs.at(-1).seenMs <= 90000) { const w = whyNoGps({ route, row: rs.at(-1), fixes, nowMs: now, furthest }); why[w] = (why[w] ?? 0) + 1; if (jumped && w.startsWith('BACK')) blocked += 1; } else why['row over 90 s'] = (why['row over 90 s'] ?? 0) + 1;
        }
        perLine[d.line].flips += flips; perLine[d.line].runs += 1;
      }
    }
  }
}
console.log('runs', runs, 'ticks', total); console.log(why); console.log('GPS->arrival forward jumps over 400 m:', jumps, 'ticks then blocked by BACK_M:', blocked); console.table(perLine);
await app.close();
