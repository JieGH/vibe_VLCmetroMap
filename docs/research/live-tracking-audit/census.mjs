// Work item A and D: every (line, live spelling) against the timetable, with the app's own matcher, and what a miss costs.
// usage: node census.mjs [YYYYMMDD] -> census.json and a table on stdout. No network.
import fs from 'node:fs';
import { load, json, timetables, ROOT } from './app.mjs';
const DAY = process.argv[2] ?? '20261201';
const app = await load(['/src/services/journeyPlanner/terminusName.js', '/src/services/busGps.js', '/src/services/journeyPlanner/busRoute.js']);
const rec = json('docs/research/live-tracking-audit/records.json');
const old = json('docs/research/bus-position/capture-2026-11-30.json');
const cal = json('src/data/stop-timetables/calendar.json');
const services = cal.dates[DAY] ?? [];
const ok = app.sameTerminus;

// live spellings: line -> dest -> Map(stop -> n)
const live = {};
const add = (l, d, s) => { const m = ((live[l] ??= {})[d] ??= new Map()); m.set(s, (m.get(s) ?? 0) + 1); };
rec.sae.forEach((r) => r.rows?.forEach(([l, d]) => add(l.trim(), d.trim(), r.s)));
old.sae.forEach(([, s, l, d]) => add(l.trim(), d.trim(), s));
// GPS trayectos
const tray = {};
const addT = (l, t) => { ((tray[l.trim()] ??= {})[t.trim()] ??= 0); tray[l.trim()][t.trim()] += 1; };
rec.gps.forEach((g) => g.f?.forEach(([l, t]) => addT(l, t)));
old.gps.forEach((g) => g.f.forEach(([l, t]) => addT(l, t)));

// GPS direction from motion: consecutive snapshots, nearest fix of the same trayecto within 700 m, projected on each direction's route.
const snaps = (list, f) => list.filter((g) => g.f).map(f);
const series = [snaps(rec.gps, (g) => ({ t: g.t, f: g.f.map(([l, t, , x, y]) => [l.trim(), t.trim(), x, y]) })), snaps(old.gps, (g) => ({ t: g.t, f: g.f.map(([l, t, , x, y]) => [l.trim(), t.trim(), x, y]) }))];
const metres = (a, b) => Math.hypot((a[2] - b[2]) * 85800, (a[3] - b[3]) * 110540);
const motionOf = (line, t, routes) => {
  const votes = routes.map(() => [0, 0]);
  series.forEach((list) => list.forEach((s, i) => {
    const prev = list[i - 1];
    if (!prev || s.t - prev.t > 70) return;
    s.f.filter((x) => x[0] === line && x[1] === t).forEach((x) => {
      const near = prev.f.filter((y) => y[0] === line && y[1] === t).map((y) => [metres(x, y), y]).sort((a, b) => a[0] - b[0]);
      if (!near.length || near[0][0] > 700 || near[0][0] < 40 || (near[1] && near[1][0] < 2 * near[0][0])) return;
      routes.forEach((r, k) => {
        const at = (p) => app.fixesOnRoute({ ...r, headsign: 'ZZZZ' }, [{ trayecto: 'a - ZZZZ', lonLat: [p[2], p[3]], fixTimeMs: 0 }]).map((c) => c.along);
        const [a, b] = [at(near[0][1]), at(x)];
        if (a.length !== 1 || b.length !== 1) return;
        if (b[0] - a[0] > 30) votes[k][0] += 1; else if (a[0] - b[0] > 30) votes[k][1] += 1;
      });
    });
  }));
  return votes;
};

const out = [];
for (const d of timetables()) {
  const heads = [...new Set(d.patterns.map((p) => p.h))];
  const routes = [];
  for (const h of heads) {
    const p = d.patterns.filter((q) => q.h === h).sort((a, b) => b.s.length - a.s.length)[0];
    routes.push({ ...(await app.loadBusRoute({ stopIds: p.s.split(' ') }, { line: d.line, headsign: h, atMin: null })), headsign: h });
  }
  const deps = Object.fromEntries(heads.map((h) => [h, 0]));
  services.forEach((s) => Object.entries(d.starts[s] ?? {}).forEach(([i, l]) => { deps[d.patterns[i].h] += l.length; }));
  // timetable headsigns that can leave from a stop
  const leaves = (stop) => [...new Set(d.patterns.filter((p) => p.s.split(' ').slice(0, -1).includes(stop)).map((p) => p.h))];
  const sae = Object.entries(live[d.line] ?? {}).map(([name, stops]) => {
    const hits = heads.filter((h) => ok(name, h, d.line));
    let right = 0; let wrong = 0; let missed = 0; let ends = 0;
    stops.forEach((n, stop) => {
      const l = leaves(stop);
      if (!l.length) ends += n; else if (!hits.length) missed += n; else if (l.some((h) => hits.includes(h))) right += n; else wrong += n;
    });
    return { name, hits, rows: { right, wrong, missed, ends }, stops: [...stops.keys()].slice(0, 8), leaves: [...new Set([...stops.keys()].flatMap(leaves))] };
  });
  const gps = Object.entries(tray[d.line] ?? {}).map(([name, n]) => ({ name, n, hits: heads.filter((h) => app.matchesDirection(name, h)), motion: Object.fromEntries(motionOf(d.line, name, routes).map((v, k) => [heads[k], v.join('/')])) }));
  out.push({
    line: d.line, heads: heads.map((h) => ({ h, patterns: d.patterns.filter((p) => p.h === h).length, departures: deps[h], saeSeen: sae.some((s) => s.hits.includes(h)), gpsSeen: gps.some((g) => g.hits.includes(h)) })), sae, gps,
  });
}
const known = new Set(out.map((o) => o.line));
const orphans = { sae: Object.fromEntries(Object.entries(live).filter(([l]) => !known.has(l)).map(([l, m]) => [l, Object.keys(m)])), gps: Object.fromEntries(Object.entries(tray).filter(([l]) => !known.has(l))) };
fs.writeFileSync(`${ROOT}/docs/research/live-tracking-audit/census.json`, JSON.stringify({ day: DAY, services, lines: out, orphans }, null, 0));
const row = (c) => console.log(`| ${c.join(' | ')} |`);
row(['Line', 'Timetable headsign', 'Departures', 'SAE spelling (rows right/wrong/missed)', 'GPS trayecto (n; matches; motion fwd/back)']);
row(['---', '---', '---', '---', '---']);
for (const o of out) {
  row([o.line, o.heads.map((h) => `${h.h}${h.saeSeen ? '' : ' [SAE not matched or not seen]'}`).join('<br>'), o.heads.map((h) => h.departures).join('<br>'),
    o.sae.map((s) => `${s.name} (${s.rows.right}/${s.rows.wrong}/${s.rows.missed})${s.hits.length > 1 ? ' AMBIGUOUS' : ''}`).join('<br>') || 'none',
    o.gps.map((g) => `${g.name} (${g.n}; ${g.hits.join('+') || 'NONE'}; ${Object.entries(g.motion).map(([k, v]) => `${k} ${v}`).join(', ')})`).join('<br>') || 'none']);
}
console.log('orphans', JSON.stringify(orphans));
await app.close();
