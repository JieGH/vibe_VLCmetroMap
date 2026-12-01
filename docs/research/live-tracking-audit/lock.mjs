// Board lock: the held departure keeps its first minute (tripProgress.js, held), so a bus whose live time drifts over 3 min is lost.
import { app, answers, hms } from './sim.mjs';
import { json } from './app.mjs';
const dep = (m, live) => ({ atMin: m, live, line: '16', headsign: 'Vinalesa' });
const leg = { type: 'ride', mode: 'bus', lines: ['16'], headsign: 'Vinalesa', from: { id: 'a', coordinates: [-0.37, 39.47] }, to: { id: 'b', coordinates: [-0.36, 39.48] }, stopIds: ['a', 'b'], stopOffsets: [0, 5], departMin: 610, departLine: '16', departHeadsign: 'Vinalesa', arriveMin: 615, departures: [dep(610), dep(620), dep(630)] };
const j = { id: 'x', legs: [leg] };
let trip = app.INITIAL_TRIP;
console.log('a bus that loses a minute per poll; the timetable says 10:10, 10:20, 10:30; the second live bus is 10 min behind it');
[610, 611, 612, 613, 614, 615, 616, 618].forEach((m, k) => {
  const nowMin = 605 + k; const arrivals = { 'bus:a': [{ atMin: m, line: '16', headsign: 'Vinalesa', seenMs: 1, targetMs: 1 }, { atMin: m + 10, line: '16', headsign: 'Vinalesa', seenMs: 1, targetMs: 1 }] };
  const live = app.liveJourney(j, { nowMin, origin: { coordinates: leg.from.coordinates }, arrivals, locked: trip.held ?? undefined, trip: app.tripOf(trip, j) });
  trip = app.advanceTrip(trip, live, { nowMin, wallMs: nowMin * 60000, fix: { position: leg.from.coordinates, accuracy: 5, fixAtMs: nowMin * 60000 } });
  const p = app.plannedDeparture(live.legs[0]);
  console.log(`now ${nowMin}, live row ${m} (in ${m - nowMin}): step ${app.stepsOf(j)[trip.cur]?.kind}, card ${live.legs[0].departMin} ${p ? (p.live ? 'live' : 'timetable') : 'no row (frozen)'}`);
});
console.log('--- how far live times drift from the first reading of one bus, recordings, tracks linked poll to poll within 150 s');
for (const [name, rec] of [['2026-11-30, 6.5 min', json('docs/research/bus-position/capture-2026-11-30.json')], ['today', json('docs/research/live-tracking-audit/records.json')]]) {
  let n = 0; const over = { 1: 0, 2: 0, 3: 0 }; const late = []; let early = 0;
  const stops = [...new Set(rec.sae.map((r) => (Array.isArray(r) ? r[1] : r.s)))];
  for (const s of stops) { const a = answers(rec, s); if (a.length < 4) continue; let open = []; const tracks = [];
    for (const x of a) { const next = []; for (const r of x.rows) { const due = app.calculateDueSeconds(r[2], '', new Date(x.t)).dueSeconds; if (due == null) continue; const t = open.filter((o) => o.k === r[0] + r[1] && !next.includes(o)).map((o) => [Math.abs(o.v.at(-1) - x.t - due * 1000), o]).sort((p, q) => p[0] - q[0])[0]; const o = t && t[0] <= 150000 ? t[1] : { k: r[0] + r[1], v: [], t: x.t }; if (!o.v.length) tracks.push(o); o.v.push(x.t + due * 1000); o.end = x.t; next.push(o); } open = next; }
    tracks.filter((t) => t.v.length >= 4).forEach((t) => { n += 1; const d = Math.max(...t.v.map((v) => Math.abs(v - t.v[0]))) / 60000; [1, 2, 3].forEach((k) => { if (d > k) over[k] += 1; }); if (d > 3) late.push(`${t.k}@${s} ${d.toFixed(1)} min in ${Math.round((t.end - t.t) / 60000)} min from ${hms(t.t)}`); if (t.v.at(-1) < t.v[0]) early += 1; }); }
  console.log(name, n, 'buses; drift over 1/2/3 min:', over, 'ended earlier than first said:', early, late.slice(0, 8));
}
await app.close();
