// One case, replayed: node case.mjs <line> <headsign> <stop> [today|old] [ride] [trip|detail]. One line per change of what is drawn.
import { simulate, brief, app } from './sim.mjs';
import { json } from './app.mjs';
const [line, headsign, stop, which = 'today', ride = '6', view = 'trip', from] = process.argv.slice(2);
const rec = which === 'old' ? json('docs/research/bus-position/capture-2026-11-30.json') : json('docs/research/live-tracking-audit/records.json');
const r = await simulate({ rec, line, headsign, stop, ride: Number(ride), view, from: from ? Date.parse(from) : undefined });
console.log(`== line ${line} to ${headsign} at ${stop}: timetable ${r.leg.departures.map((d) => `${Math.floor(d.atMin / 60)}:${String(Math.floor(d.atMin % 60)).padStart(2, '0')}`).join(' ')}`);
console.log(brief(r.out, (o) => `GPS on route ${o.fixes.map((f) => `${Math.round(o.board - f.along)}m/${Math.round((o.t - f.fixTimeMs) / 1000)}s`).join(' ') || '-'} (${o.gps.map((g) => g.trayecto).join('|').slice(0, 90)})`));
await app.close();
