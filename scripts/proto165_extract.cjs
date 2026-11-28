// Prototype-only (#165): Station Timetable for a few stations, keyed by service_id.
const fs = require('fs');
const D = '20260902_084044_Metro_Valencia/';
const rows = (f) => { const [h, ...l] = fs.readFileSync(D + f, 'utf8').trim().split(/\r?\n/); const k = h.split(',').map(s => s.trim()); return l.map(r => Object.fromEntries(r.split(',').map((v, i) => [k[i], v.trim()]))); };
const WANT = { 122: 'Ayora', 71: 'Xàtiva', 70: 'Colón', 69: 'Alameda' };
const route = Object.fromEntries(rows('routes.txt').map(r => [r.route_id, r.route_short_name]));
const trip = Object.fromEntries(rows('trips.txt').map(t => [t.trip_id, t]));
const dates = {};
rows('calendar_dates.txt').forEach(c => { if (c.exception_type === '1') (dates[c.date] ||= []).push(c.service_id); });
const out = { feedEnd: Object.keys(dates).sort().pop(), dates, stations: {} };
Object.values(WANT).forEach(n => (out.stations[n] = {}));
rows('stop_times.txt').forEach(s => {
  if (!WANT[s.stop_id]) return;
  const t = trip[s.trip_id]; if (!t) return;
  const [h, m] = s.departure_time.split(':').map(Number);
  ((out.stations[WANT[s.stop_id]][t.service_id] ||= [])).push([h * 60 + m, route[t.route_id], t.trip_headsign]);
});
Object.values(out.stations).forEach(st => Object.values(st).forEach(a => a.sort((x, y) => x[0] - y[0])));
fs.writeFileSync('src/data/proto165_timetable.json', JSON.stringify(out));
