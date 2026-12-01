// Case 9: lines 16, 92 and 32 went to Ride with the user standing at the stop. The real tracker (heartbeats), liveJourney, tripProgress, busMarkerTarget.
import { app, hms, legAt } from './sim.mjs';
import { load, json } from './app.mjs';
const { createLiveTracker } = await load(['/src/services/liveTracking.js']);
const real = Date.now; const base = Date.parse('2026-12-01T00:00:00+01:00');
const real16 = legAt('16', 'Poeta Querol', '1151', 9, Date.parse('2026-12-01T10:15:23+01:00')); const at = (i) => json('src/data/emt_stops.json').find((s) => s.stopCode === real16.stopIds[i]).coordinates;
const A = at(0); const N = at(1); const Z = at(9); const START = [N[0] + 0.0015, N[1] + 0.0009]; // trip.mjs starts beside stop 12 of the pattern: the NEXT stop, then jumps to 1151
// Line 16 at 10:15: the plan was made at 10:15:23 (minute floored to 615). SAE: "Pròxim" (30 s) and 11 min; the next answer (40 s later) has only the second.
const t0 = Date.parse('2026-12-01T10:15:23+01:00'); const toMin = (ms) => 615 + (ms - t0) / 60000;
const tt = [626, 635].map((m) => ({ atMin: m, live: false, line: '16', headsign: 'Poeta Querol' }));
const walk = { type: 'walk', from: { coordinates: START }, to: { id: '1151', coordinates: A }, metres: 190, plannedMetres: 190, minutes: 3, exactMin: 2.4, platformMin: 0 };
const leg = { type: 'ride', mode: 'bus', lines: ['16'], headsign: 'Poeta Querol', from: { id: '1151', kind: 'busStop', coordinates: A }, to: { id: real16.stopIds[9], coordinates: Z }, stopIds: real16.stopIds, stopOffsets: real16.stopOffsets, departMin: 626, departLine: '16', departHeadsign: 'Poeta Querol', arriveMin: 634, departures: tt };
const J = { id: 'j', legs: [walk, leg], leaveMin: 623 };
const run = (label, { walk2 = false, every = null, accuracy = 5, stop2 = false, tidy = false }) => {
  let now = t0; Date.now = () => now; let watch = null; let timers = [];
  const provider = { watchPosition: async (_o, cb) => { watch = cb; return 1; }, clearWatch: async () => {}, getCurrentPosition: async () => null };
  let fix = { position: walk.from.coordinates, accuracy: 5, fixAtMs: t0 }; let n = 0;
  const tr = createLiveTracker({ onFix: (f) => { fix = { position: f.coordinates, accuracy: f.accuracy, fixAtMs: f.updatedAt }; n += 1; }, provider, now: () => now, setTimer: (f, ms) => { timers.push([now + ms, f]); return timers.length; }, clearTimer: () => {}, doc: null });
  const push = (c, acc) => watch?.({ coords: { longitude: c[0], latitude: c[1], accuracy: acc }, timestamp: now }, null);
  return (async () => {
    tr.setNavigating(true); tr.start({ coordinates: walk.from.coordinates, accuracy: 5 }); await new Promise((r) => setTimeout(r, 5));
    let trip = app.INITIAL_TRIP; let prev = null; let was = ''; let wall = t0; let arrivals; console.log(label, process.env.ONROUTE === 'off' ? '[onRoute OFF]' : '[onRoute ON]');
    for (let s = 0; s <= (walk2 ? 330 : 100); s += 1) {
      now = t0 + s * 1000;
      if (walk2 && s > 10) { const u = Math.min(1, (s - 10) / 240); if (s % 5 === 0) push([A[0] + u * (N[0] - A[0]), A[1] + u * (N[1] - A[1])], 5); } else if (stop2 && s >= 40) { if (s % 4 === 0) push([N[0], N[1] + s * 1e-6], accuracy); } else if (s === 10) push(A, accuracy); else if (every && s > 10 && (s - 10) % every === 0) push(A, accuracy);
      if (s % 40 === 0) arrivals = { 'bus:1151': (s === 0 && !tidy ? [0.5, 11] : [11 - s / 60]).map((m) => ({ atMin: toMin(now + m * 60000), line: '16', headsign: 'Poeta Querol', targetMs: now + m * 60000, seenMs: now })) };
      if (s % 10 === 0 || fix.fixAtMs === now) wall = now;
      const nowMin = toMin(wall);
      const live = app.liveJourney(J, { nowMin, origin: { coordinates: fix.position }, arrivals, locked: trip.held ?? undefined, trip: app.tripOf(trip, J) });
      trip = app.advanceTrip(trip, live, { nowMin, wallMs: wall, fix });
      const step = app.stepsOf(J)[trip.cur]; const l = live.legs[1]; const p = app.plannedDeparture(l);
      prev = app.busMarkerTarget({ live, planned: J, view: s < 7 ? 'detail' : 'trip', step, nowMs: wall, toWall: (m) => base + m * 60000, prev });
      const k = `${step?.kind} | Board card ${(l.departMin - nowMin).toFixed(0)} min ${p ? (p.live ? 'live' : 'timetable') : 'FROZEN, no row'} | held ${trip.held?.departMin.toFixed(1) ?? '-'} | marker ${prev && !prev.gone ? `bus at ${prev.atMin.toFixed(1)}` : 'none'}`;
      const key = `${step?.kind}${Boolean(p)}${trip.held?.departMin}${prev?.id}`;
      if (key !== was) { was = key; console.log(`  ${hms(now)} ${k} | fix ${Math.round((now - fix.fixAtMs) / 1000)} s old, acc ${fix.accuracy}, ${n} fixes`); }
    }
    Date.now = real;
  })();
};
await run('A. emulated browser: one fix at the stop, then silence', {});
await run('B. the same with a reading every 5 s (a phone outdoors)', { every: 5 });
await run('C. a reading every 5 s but accuracy 80 m (a phone between buildings, limit 65 m)', { every: 5, accuracy: 80 });
await run('D. a reading every 30 s (throttled or indoors)', { every: 30 });
await run('E. silence, but no earlier bus in the first answer (held 11 min)', { tidy: true });
await run('F. control: the same, then readings at the NEXT stop from +40 s (onRoute must board here when on)', { every: 5, stop2: true, tidy: true });
await run('G. control: walks at 1.4 m/s from the stop to the next one and stands there (only onRoute can board this)', { walk2: true, every: 5, tidy: true });
await app.close(); process.exit(0);
