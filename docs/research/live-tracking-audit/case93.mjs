// Case 10: line 93, 10:19:40 to 10:20:40. Rows read off the Board cards of L93-08 (3 and 4 min live) and L93-09 (4 min live, 11 timetable): inferred, not recorded.
import { app, hms } from './sim.mjs';
const base = Date.parse('2026-12-01T00:00:00+01:00'); const t = (x) => Date.parse(`2026-12-01T${x}+01:00`); const at = (ms) => (ms - base) / 60000; const toWall = (m) => base + m * 60000;
const tt = [626, 632, 639].map((m) => ({ atMin: m, live: false, line: '93', headsign: 'Pass. Marítim' }));
const leg = { type: 'ride', mode: 'bus', lines: ['93'], headsign: 'Pass. Marítim', from: { id: '712', coordinates: [-0.36, 39.46] }, to: { id: 'z', coordinates: [-0.34, 39.47] }, stopIds: ['712', 'z'], stopOffsets: [0, 9], departMin: 626, departLine: '93', departHeadsign: 'Pass. Marítim', arriveMin: 635, departures: tt };
const J = { id: 'j', legs: [leg] }; let trip = app.INITIAL_TRIP; let prev = null; const route = { anchors: [[0, 0], [5000, 20]], stops: [{ along: 0 }, { along: 5000 }], boardAlong: 5000 }; let est = null; const rows = [];
// 10:16:29 two buses at 7 and 8 min (the card shows both live); 10:19:23 at 3 and 4; 10:20:35 one row, 4 min
const ans = [['10:16:25', [7, 8]], ['10:17:05', [6, 7]], ['10:17:45', [5, 6]], ['10:18:25', [4.6, 5.6]], ['10:19:05', [3.6, 4.6]], ['10:20:25', [4]]];
let k = -1;
for (let now = t('10:16:25'); now <= t('10:22:40'); now += 5000) {
  while (ans[k + 1] && t(ans[k + 1][0]) <= now) k += 1;
  const s = t(ans[k][0]); const arrivals = { 'bus:712': ans[k][1].map((m) => ({ atMin: at(s + m * 60000), line: '93', headsign: 'Pass. Marítim', seenMs: s, targetMs: s + m * 60000 })) };
  const nowMin = at(now); const live = app.liveJourney(J, { nowMin, origin: { coordinates: leg.from.coordinates }, arrivals, locked: trip.held ?? undefined, trip: app.tripOf(trip, J) });
  trip = app.advanceTrip(trip, live, { nowMin, wallMs: now, fix: { position: leg.from.coordinates, accuracy: 5, fixAtMs: now } });
  const step = app.stepsOf(J)[trip.cur]; prev = app.busMarkerTarget({ live, planned: J, view: 'trip', step, nowMs: now, toWall, prev });
  if (prev && !prev.gone) { if (prev.row && rows.at(-1)?.seenMs !== prev.row.seenMs) rows.push(prev.row); if (est && est.depId !== prev.id) rows.splice(0, rows.length, ...(prev.row ? [prev.row] : [])); est = app.estimateBus({ route, departure: { id: prev.id, scheduledMs: prev.scheduledMs }, rows, fixes: [], nowMs: now, prev: est }); }
  const p = app.plannedDeparture(live.legs[0]);
  if (now % 20000 === 5000 || now === t('10:20:40')) console.log(hms(now), `answer ${ans[k][0]} [${ans[k][1]}] | Board card ${(live.legs[0].departMin - nowMin).toFixed(1)} ${p?.live ? 'live' : p ? 'timetable' : 'FROZEN'} | marker ${prev?.gone ? 'gone' : `${est.minutes.toFixed(1)} ${est.kind} row age ${Math.round((now - prev.row.seenMs) / 1000)} s`} id ${prev?.id} siblings ${prev?.siblings.map((x) => x.toFixed(1))}`);
}
await app.close();
