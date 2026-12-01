// Case 3: the log of 10:11-10:13 (disc at "10 min" for about 10 s every 40 s). SAE holds 11 min, asked every 40 s (cadence.mjs); one GPS bus at 1 s steps.
import { app, legAt, hms } from './sim.mjs';
const t0 = Date.parse('2026-12-01T10:10:37+01:00');
const leg = legAt('19', 'Est.del Nord', '1590', 8, t0);
const route = await app.loadBusRoute({ stopIds: leg.stopIds }, { line: '19', headsign: 'Est.del Nord', atMin: 621 });
for (const [label, every] of [['asked every 40 s, SAE holds 11 min', 40], ['asked every 20 s, SAE holds 11 min', 20]]) {
  let est = null; let was = null; let row; console.log(label);
  for (let s = 0; s <= 160; s += 1) {
    const now = t0 + s * 1000; if (s % every === 0) row = { seenMs: now, targetMs: now + 11 * 60000 };
    est = app.estimateBus({ route, departure: { id: 'a' }, rows: [row], fixes: [{ along: 5, fixTimeMs: now - 45000 }], nowMs: now, prev: est });
    if (est.source !== was) { console.log(` ${hms(now)} (+${s} s) left ${est.minutes.toFixed(2)} min: ${est.source} ${est.kind}`); was = est.source; }
  }
}
await app.close();
