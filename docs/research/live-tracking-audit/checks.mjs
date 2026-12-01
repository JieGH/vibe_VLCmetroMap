// Work items B and D: small deterministic proofs of single behaviours, with the real modules. No network.
import { simulate, app, hms, legAt } from './sim.mjs';
import { json, timetables } from './app.mjs';
const real = Date.now;
console.log('--- 1. static: one live name for two different next stops of a line at one stop (name cannot tell the direction)');
for (const d of timetables()) {
  const at = {};
  d.patterns.forEach((p) => { const s = p.s.split(' '); s.slice(0, -1).forEach((id, i) => { ((at[id] ??= {})[p.h] ??= new Set()).add(s[i + 1]); }); });
  const amb = Object.entries(at).flatMap(([id, m]) => Object.entries(m).filter(([, n]) => n.size > 1).map(([h, n]) => `${id} "${h}" next ${[...n].join('/')}`));
  if (amb.length) console.log(d.line, amb.join('; '));
}
console.log('--- 2. short working / variant: a live row of the same name that does not reach the alighting stop');
for (const d of timetables()) {
  let pairs = 0; let bad = 0;
  const byH = {}; d.patterns.forEach((p) => { (byH[p.h] ??= new Set()).add(p.s); });
  Object.values(byH).forEach((set) => { const ps = [...set].map((x) => x.split(' ')); ps.forEach((p) => p.forEach((a, i) => p.slice(i + 1).forEach((b) => { pairs += 1; if (ps.some((q) => q !== p && q.slice(0, -1).includes(a) && !q.slice(q.indexOf(a) + 1).includes(b))) bad += 1; }))); });
  if (bad) console.log(d.line, `${bad} of ${pairs} (board, alight) pairs`);
}
console.log('--- 3. stop-line pairs with exactly one headsign leaving');
let one = 0; let many = 0;
for (const d of timetables()) { const at = {}; d.patterns.forEach((p) => p.s.split(' ').slice(0, -1).forEach((s) => { (at[s] ??= new Set()).add(p.h); })); Object.values(at).forEach((s) => { if (s.size === 1) one += 1; else many += 1; }); }
console.log({ one, many });
console.log('--- 4. GPS: lines with several routes under one GPS-matched headsign (opposite direction accepted by name)');
for (const d of timetables()) {
  const fam = {}; d.patterns.forEach((p) => { const s = p.s.split(' '); (fam[p.h] ??= new Set()).add(`${s[0]}>${s.at(-1)}`); });
  Object.entries(fam).forEach(([h, s]) => { if (s.size > 1) console.log(d.line, h, [...s].join(' ')); });
}
console.log('--- 5. SAE clock text in <minutos> (HH:MM:SS)');
const xml = '<e><bus><linea>23</linea><destino>Forn</destino><minutos>11:20:49</minutos><horaLlegada/><error/></bus></e>';
console.log(app.parseEmtArrivalXml(xml, new Date('2026-12-01T10:15:28+01:00')));
console.log('--- 6. GPS clock: a wall-clock row N min old, first seen by this phone, no Date header: the age the app believes');
for (const [n, others] of [[10, 0], [29, 0], [31, 0], [40, 0], [61, 0], [40, 2], [40, 1]]) {
  app.clearBusGps(); const now = Date.parse('2026-12-01T10:15:00+01:00'); Date.now = () => now;
  const f = (age) => ({ properties: { linea: '63', trayecto: 'a - b', fecha: now + 3.6e6 - age * 60000 }, geometry: { coordinates: [-0.37, 39.47] } });
  const gps = await app.getLineGps('63', { fetchFn: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ features: [f(n), ...Array(others).fill(0).map(() => f(0.5))] }) }) });
  console.log(`true age ${n} min, ${others} fresh rows beside it: believed ${gps.map((g) => `${Math.round((now - g.fixTimeMs) / 1000)} s`).join(', ')}`);
}
console.log('--- 7. partial rule: a line drops from 5 to 2 buses for good; what is served over time');
{ app.clearBusGps(); const t0 = Date.parse('2026-12-01T10:00:00+01:00');
  const f = (i, age, now) => ({ properties: { linea: '16', trayecto: 'a - b', fecha: now - age * 1000 }, geometry: { coordinates: [-0.37 - i / 1000, 39.47] } });
  for (let k = 0; k <= 8; k += 1) { const now = t0 + k * 30000; Date.now = () => now; const n = k === 0 ? 5 : 2;
    const g = await app.getLineGps('16', { fetchFn: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ features: Array.from({ length: n }, (_, i) => f(i, 20, now)) }) }) });
    console.log(`+${k * 30} s: feed ${n}, served ${g.length}, ages ${g.map((x) => Math.round((now - x.fixTimeMs) / 1000)).join()}`); } }
Date.now = real;
console.log('--- 8. metro: FGV destinations of records.json against the timetable');
{ const rec = json('docs/research/live-tracking-audit/records.json'); const cal = json('src/data/station-timetables/calendar.json'); const miss = new Set(); let n = 0;
  rec.fgv.forEach((r) => r.rows.forEach(([l, dest]) => { n += 1; const d = json(`src/data/station-timetables/L${l}.json`); const hs = [...new Set(d.patterns.map((p) => p.h))]; const hit = hs.filter((h) => app.sameTerminus(h, dest, String(l), 'metro')); if (hit.length !== 1 || hit[0] !== dest) miss.add(`L${l} "${dest}" -> ${JSON.stringify(hit)}`); }));
  console.log(n, 'rows; not exactly one equal headsign:', [...miss]);
  const pairs = []; for (let l = 1; l <= 10; l += 1) { const d = json(`src/data/station-timetables/L${l}.json`); const hs = [...new Set(d.patterns.map((p) => p.h))]; hs.forEach((a) => hs.forEach((b) => { if (a < b && app.sameTerminus(a, b, String(l), 'metro')) pairs.push(`L${l} ${a} = ${b}`); })); }
  console.log('headsign pairs the matcher merges:', pairs, Object.keys(cal.stops).length); }
console.log('--- 9. the wrong train: a leg to Torrent Avinguda at Empalme on line 1, live "Torrent" in 3 min');
{ const leg = { type: 'ride', mode: 'metro', lines: ['1'], headsign: 'Torrent Avinguda', from: { id: 'x' }, to: {}, stopIds: ['x', 'y'], departMin: 610, departLine: '1', departHeadsign: 'Torrent Avinguda', arriveMin: 630, departures: [{ atMin: 610, live: false, line: '1', headsign: 'Torrent Avinguda' }] };
  const j = app.liveJourney({ id: 'm', legs: [leg] }, { nowMin: 600, arrivals: { 'metro:x': [{ atMin: 603, line: '1', headsign: 'Torrent' }] } }); console.log(j.legs[0].departures); }
await app.close();
void simulate; void hms; void legAt;
