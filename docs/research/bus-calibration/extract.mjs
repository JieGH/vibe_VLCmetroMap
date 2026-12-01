// Samples for the calibration study: a live row of a bus that has GPS, at the moment of a GPS fix of the SAME bus.
// The bus is identified in hindsight: the GPS track must pass the stop when the row series ran out. Never by the nearest position.
// usage: node extract.mjs capture.json [...] -> samples-<name>.json ({samples, legs, passes}); capture = pack.py's records.json or the old capture.
import fs from 'node:fs';
import path from 'node:path';
import { load, json } from '../live-tracking-audit/app.mjs';

const M = await load(['/src/services/journeyPlanner/busRoute.js', '/src/services/journeyPlanner/terminusName.js', '/src/services/emtArrivalService.js']);
const LINK_MAX_S = 120; // longest gap inside one GPS track
const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const dayMin = (t) => { const d = new Date(t * 1000); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; }; // run with TZ=Europe/Madrid

const read = (file) => {
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = Array.isArray(c.sae[0]);
  const sae = old
    ? Object.values(c.sae.reduce((m, [t, s, ...r]) => { (m[`${t}|${s}`] ??= { t, s, rows: [] }).rows.push(r); return m; }, {}))
    : c.sae.filter((r) => !r.err);
  const gps = c.gps.filter((g) => !g.err && g.f.length).map((g) => {
    const f = g.f.map((r) => (old ? r : [r[0], r[1], r[2] / 1000, r[3], r[4]]));
    const off = med(f.map((r) => r[2])) - g.t > 1800 ? 3600 : 0; // ADR-0014 (winter time)
    return { t: g.t, rows: f.map(([l, tr, fe, x, y]) => ({ line: String(l).trim(), trayecto: tr, lonLat: [x, y], fixTimeMs: Math.min(fe - off, g.t) * 1000 })) };
  });
  return { sae, gps };
};

// Tracks of one route: fixes linked from snapshot to snapshot. A link with a near rival is not made, so two buses never merge.
const tracksOf = (route, line, gps) => {
  const seen = new Set();
  const fixes = [];
  for (const snap of gps) {
    for (const f of M.fixesOnRoute(route, snap.rows.filter((r) => r.line === line))) {
      const key = `${Math.round(f.fixTimeMs / 1000)}|${Math.round(f.along / 5)}`;
      if (!seen.has(key)) { seen.add(key); fixes.push({ t: f.fixTimeMs / 1000, a: f.along }); }
    }
  }
  fixes.sort((x, y) => x.t - y.t);
  const open = []; const all = [];
  for (const f of fixes) {
    const c = open.filter((k) => { const l = k.at(-1); const dt = f.t - l.t; const d = f.a - l.a; return dt > 5 && dt <= LINK_MAX_S && d > -40 && d < 17 * dt + 30; });
    const cost = (k) => Math.abs(f.a - k.at(-1).a - 4.5 * (f.t - k.at(-1).t));
    c.sort((x, y) => cost(x) - cost(y));
    if (c.length && (c.length < 2 || cost(c[1]) > cost(c[0]) + 200)) {
      c[0].push(f);
    } else { const k = [f]; open.push(k); all.push(k); if (c.length) for (const x of c) open.splice(open.indexOf(x), 1); }
  }
  return all.filter((k) => k.length >= 3);
};

const out = { samples: [], legs: [], passes: [], geo: [] };
const geoKey = new Map();
const geoOf = (r) => { const k = `${r.line}|${r.headsign}|${r.shape.length}|${r.shape[0]}|${r.shape.at(-1)}`; if (!geoKey.has(k)) { geoKey.set(k, out.geo.length); const n = Math.floor(r.anchors.at(-1)[0] / 50); out.geo.push(Array.from({ length: n + 1 }, (_, i) => M.pointAt(r, i * 50).map((v) => +v.toFixed(5)))); } return geoKey.get(k); };
const routes = new Map(); const trackCache = new Map();
const stats = {};
const bump = (k) => { stats[k] = (stats[k] ?? 0) + 1; };

for (const [fi, file] of process.argv.slice(2).entries()) {
  const { sae, gps } = read(file);
  const gpsLines = new Set(gps.flatMap((g) => g.rows.map((r) => r.line)));
  const stops = [...new Set(sae.map((r) => r.s))];
  for (const line of gpsLines) {
    let data; try { data = json(`src/data/stop-timetables/L${line}.json`); } catch { continue; }
    for (const stop of stops) {
      const polls = sae.filter((r) => r.s === stop).sort((a, b) => a.t - b.t);
      for (const headsign of new Set(data.patterns.filter((p) => p.s.split(' ').includes(stop)).map((p) => p.h))) {
        const last = data.patterns.find((p) => p.h === headsign && p.s.split(' ').includes(stop)).s.split(' ').at(-1);
        if (last === stop) continue;
        const rows = polls.map((p) => ({ t: p.t, r: p.rows.filter((r) => r[0] === line && M.sameTerminus(r[1], headsign, line)).map((r) => {
          const due = M.calculateDueSeconds(r[2], r[3], new Date(p.t * 1000));
          return due.dueSeconds == null ? null : { text: r[2], target: p.t + due.dueSeconds };
        }).filter(Boolean) }));
        if (!rows.some((p) => p.r.length)) continue;
        const atMin0 = dayMin(polls[0].t);
        const key0 = `${fi}|${line}|${headsign}|${stop}`;
        const base = await M.loadBusRoute({ stopIds: [stop, last] }, { line, headsign, atMin: atMin0 + 20 });
        if (!base) { bump('no-route'); continue; }
        const tk = `${fi}|${line}|${headsign}|${base.shape.length}|${base.shape[0]}|${base.shape.at(-1)}`;
        if (!trackCache.has(tk)) {
          const tr = tracksOf(base, line, gps); trackCache.set(tk, tr);
          for (const k of tr) out.legs.push({ d: fi, line, headsign, f: k.map((x) => [Math.round(x.t), Math.round(x.a), ...M.pointAt(base, x.a).map((v) => +v.toFixed(6))]) });
        }
        const S = base.boardAlong;
        for (const k of trackCache.get(tk)) {
          const i = k.findIndex((x) => x.a >= S - 20);
          if (i < 1) continue;
          const [p, q] = [k[i - 1], k[i]];
          if (q.t - p.t > 90) continue;
          const T = p.t + ((S - 20 - p.a) / Math.max(1, q.a - p.a)) * (q.t - p.t);
          bump('passes');
          const before = rows.filter((x) => x.t <= T + 5);
          const end = before.at(-1);
          if (!end || T - end.t > 130 || !end.r.length) { bump('no-row-at-end'); continue; }
          const ranked = [...end.r].sort((a, b) => Math.abs(a.target - T) - Math.abs(b.target - T));
          if (Math.abs(ranked[0].target - T) > 150) { bump('no-match'); continue; }
          if (ranked[1] && Math.abs(ranked[1].target - T) < Math.abs(ranked[0].target - T) + 120) { bump('ambiguous'); continue; }
          const series = [{ seen: end.t, ...ranked[0] }];
          for (let j = before.length - 2; j >= 0; j -= 1) {
            const poll = before[j]; const ref = series[0];
            if (ref.seen - poll.t > 200) break;
            const c = [...poll.r].sort((a, b) => Math.abs(a.target - ref.target) - Math.abs(b.target - ref.target));
            if (!c[0] || Math.abs(c[0].target - ref.target) > 180 || (c[1] && Math.abs(c[1].target - ref.target) < Math.abs(c[0].target - ref.target) + 60)) break;
            series.unshift({ seen: poll.t, ...c[0] });
          }
          const rk = `${line}|${headsign}|${stop}|${Math.round(dayMin(T))}`;
          if (!routes.has(rk)) routes.set(rk, await M.loadBusRoute({ stopIds: [stop, last] }, { line, headsign, atMin: dayMin(T) }));
          const route = routes.get(rk);
          if (!route || Math.abs(route.boardAlong - S) > 30) { bump('variant'); continue; }
          const pass = out.passes.length;
          out.passes.push({ d: fi, line, headsign, stop, S: Math.round(S), T: Math.round(T), anchors: route.anchors, stops: route.stops.map((s) => Math.round(s.along)), geo: geoOf(route), series: series.map((r) => [Math.round(r.seen), Math.round(r.target), r.text]) });
          bump('tracked');
          for (const f of k) {
            if (f.t >= T) break;
            const r = series.filter((x) => x.seen <= f.t).at(-1);
            if (!r || f.t - r.seen > 90) continue;
            out.samples.push({ p: pass, line, t: Math.round(f.t), a: Math.round(f.a), dist: Math.round(S - f.a), left: Math.round(r.target - f.t), real: Math.round(T - f.t), age: Math.round(f.t - r.seen), text: r.text });
          }
        }
      }
    }
  }
}
const name = process.env.OUT ?? 'samples.json';
fs.writeFileSync(path.join(import.meta.dirname, name), JSON.stringify(out));
console.log(stats, 'samples', out.samples.length, 'passes', out.passes.length, 'lines', new Set(out.samples.map((s) => s.line)).size, 'tracks', out.legs.length);
M.close();
