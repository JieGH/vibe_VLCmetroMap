// Case 9 (found during the audit): the marker follows another bus than the Board card. Line 92 at 1597, 2026-12-01 10:21 (t2.log).
import { app } from './sim.mjs';
const now = Date.parse('2026-12-01T10:21:10+01:00'); const base = Date.parse('2026-12-01T00:00:00+01:00');
const toWall = (m) => base + m * 60000; const at = (ms) => (ms - base) / 60000;
const tt = [{ atMin: 627, live: false, line: '92', headsign: 'Campanar' }, { atMin: 635, live: false, line: '92', headsign: 'Campanar' }];
const leg = (deps, d) => ({ type: 'ride', mode: 'bus', lines: ['92'], from: { id: '1597' }, stopIds: ['1597', '1598'], headsign: 'Campanar', departures: deps, departMin: d.atMin, departLine: '92', departHeadsign: 'Campanar' });
const live = { atMin: at(now) + 0.3, live: true, line: '92', headsign: 'Campanar', seenMs: now - 5000, targetMs: now + 18000 };
const step = { legIndex: 0, kind: 'board' };
const J = (deps, d) => ({ id: 'j', legs: [leg(deps, d)] });
const first = app.busMarkerTarget({ live: J([live, ...tt], tt[0]), planned: J(tt, tt[0]), view: 'detail', nowMs: now, toWall });
const moved = app.busMarkerTarget({ live: J([live, ...tt], live), planned: J(tt, tt[0]), view: 'trip', step, nowMs: now, toWall, prev: first });
console.log('preview: card on the 10:27 timetable bus (the 10:21 one is not catchable yet); marker:', first.atMin, Boolean(first.row));
console.log('at the stop: card on the live 10:21 bus; marker still:', moved.atMin, 'row', moved.row, '(wrong bus)');
// A live row over 3 min EARLIER than the timetable one, first answer after the plan was drawn
const p0 = app.busMarkerTarget({ live: J(tt, tt[0]), planned: J(tt, tt[0]), view: 'detail', nowMs: now, toWall });
for (const off of [-5, -4, -3, 3, 4, 5]) {
  const t = 627 + off; const l = { atMin: t, live: true, line: '92', headsign: 'Campanar', seenMs: now, targetMs: toWall(t) };
  const r = app.busMarkerTarget({ live: J([l, tt[1]], l), planned: J(tt, tt[0]), view: 'detail', nowMs: now, toWall, prev: p0 });
  console.log(`timetable 10:27, the first live answer says ${off} min: marker follows ${r.atMin} (card ${t}), live ${Boolean(r.row)}`);
}
await app.close();
