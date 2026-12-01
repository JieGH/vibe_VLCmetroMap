// Case 8: variants of one headsign running on the same day: their departures, the stops only one of them serves, and one replay.
import { app, simulate, brief } from './sim.mjs';
import { json, timetables } from './app.mjs';
const cal = json('src/data/stop-timetables/calendar.json'); const sv = cal.dates[process.argv[2] ?? '20261201'];
for (const d of timetables()) { const by = {}; d.patterns.forEach((p, i) => { const n = sv.reduce((a, s) => a + (d.starts[s]?.[i]?.length ?? 0), 0); if (n) { const k = (by[p.h] ??= {}); k[p.s] = (k[p.s] ?? 0) + n; } });
  Object.entries(by).forEach(([h, m]) => { const ks = Object.keys(m); if (ks.length < 2) return; const all = ks.map((k) => k.split(' ')); console.log(d.line, h, ks.map((k, i) => `${m[k]} trips of ${all[i].length} stops, own stops: ${all[i].filter((s) => !all.some((q, j) => j !== i && q.includes(s))).join(',') || 'none'}`).join(' | ')); }); }
const rec = json('docs/research/live-tracking-audit/records.json');
const want = [['10', 'Sant Marcel.li'], ['32', 'P. Ajuntament'], ['62', 'Benimàmet'], ['73', 'Sant Isidre'], ['60', 'Torrefiel'], ['6', 'Torrefiel']];
for (const [line, h] of want) { const d = timetables().find((x) => x.line === line); const sets = [...new Set(d.patterns.filter((p) => p.h === h && sv.some((s) => d.starts[s]?.[d.patterns.indexOf(p)])).map((p) => p.s))].map((s) => s.split(' ')); if (sets.length < 2) continue;
  const a = rec.sae.find((r) => r.rows?.some((x) => x[0] === line && app.sameTerminus(x[1], h, line)) && sets.every((s) => s.slice(0, -1).includes(r.s))); if (!a) continue;
  const other = sets.find((s) => s.some((x) => !sets.find((q) => q !== s).includes(x) && s.indexOf(x) > s.indexOf(a.s))); if (!other) continue;
  const own = other.find((x) => !sets.find((q) => q !== other).includes(x) && other.indexOf(x) > other.indexOf(a.s)); const ride = other.indexOf(own) - other.indexOf(a.s);
  const r = await simulate({ rec: { sae: [a], gps: [] }, line, headsign: h, stop: a.s, ride, minStops: other.length, from: a.t * 1000, to: a.t * 1000 + 2000 }).catch(() => null); if (!r) continue;
  console.log(`REPLAY line ${line} ${a.s} to ${own} (served by one variant only): timetable of that variant ${r.leg.departures.map((x) => x.atMin).join()}; app shows: ${r.out.at(-1).departures.map((x) => `${x.atMin.toFixed(0)}${x.live ? ' live' : ''}`).join()}`); }
await app.close(); void brief;
