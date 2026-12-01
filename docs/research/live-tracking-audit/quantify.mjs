// Work item D: today's recorded answers, each through "plan drawn first, then the first live answer": does the card use the live row, does the marker follow the card's bus?
import { simulate, answers, app } from './sim.mjs';
import { json, timetables } from './app.mjs';
const rec = json('docs/research/live-tracking-audit/records.json');
const seen = new Set(); const res = { detail: {}, trip: {} }; const ex = {}; const lines = {};
for (const r of rec.sae) {
  if (!r.rows || seen.has(r.s)) continue; seen.add(r.s);
  const a = answers(rec, r.s)[0];
  for (const d of timetables()) for (const h of new Set(d.patterns.filter((p) => p.s.split(' ').slice(0, -1).includes(r.s)).map((p) => p.h))) {
    if (!a.rows.some((x) => x[0] === d.line)) continue;
    for (const view of ['detail', 'trip']) {
      let q; try { q = await simulate({ rec: { sae: [{ s: r.s, t: a.t / 1000, rows: a.rows }], gps: [] }, line: d.line, headsign: h, stop: r.s, ride: 3, from: a.t - 2000, to: a.t + 12000, view }); } catch { continue; }
      const o = q.out.at(-1); 
      const markLive = Boolean(o.row); const tgt = o.id == null ? 'no marker' : o.gone ? 'gone' : markLive ? 'live' : 'timetable';
      const k = `card ${o.live ? 'live' : o.card == null ? 'held, no row' : 'timetable'} / marker ${tgt}`;
      res[view][k] = (res[view][k] ?? 0) + 1; (ex[`${view} ${k}`] ??= []).push(`${d.line}@${r.s}>${h}[${o.sae.join(';')}] card ${o.card?.toFixed(0)}`);
      if (view === 'detail') { const L = (lines[`${d.line} ${h}`] ??= [0, 0]); L[0] += 1; if (!o.live) L[1] += 1; }
    }
  }
}
console.log(res); for (const [k, v] of Object.entries(ex)) if (!/card live \/ marker live/.test(k)) console.log(k, v.length, v.slice(0, 14));
console.log('cards without live, by direction', Object.entries(lines).filter(([, v]) => v[1]).map(([k, v]) => `${k} ${v[1]}/${v[0]}`).join('; '));
await app.close();
