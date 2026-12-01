// Replays a recording through the app's real modules: parse, liveJourney, tripProgress, busMarkerTarget, busGps, busRoute,
// busPosition, busMarkerMotion. The clock is the recording's: Date.now is replaced. No network. A user stands at the stop (Board).
import { load, json, timetables } from './app.mjs';
const realNow = Date.now;
const P = '/src/services/journeyPlanner/';
export const app = await load([`${P}liveJourney.js`, `${P}busMarkerTarget.js`, `${P}busRoute.js`, `${P}busPosition.js`, `${P}tripProgress.js`, `${P}journeyShape.js`, `${P}terminusName.js`, '/src/services/busGps.js', '/src/services/emtArrivalService.js', '/src/utils/busMarkerMotion.js']);
const coords = new Map(json('src/data/emt_stops.json').map((s) => [String(s.stopCode), s]));
const cal = json('src/data/stop-timetables/calendar.json');
export const hms = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid' });
const dayKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).replaceAll('-', '');
export const midnight = (ms) => { const [h, m, s] = hms(ms).split(':').map(Number); return Math.floor(ms / 1000) * 1000 - ((h * 60 + m) * 60 + s) * 1000; };

/** The stop's answers in one shape: [{ t(ms), rows: [[line, dest, min, clock]] }]. */
export const answers = (rec, stop) => (Array.isArray(rec.sae[0])
  ? Object.values(rec.sae.filter((r) => r[1] === stop).reduce((a, r) => { (a[r[0]] ??= { t: r[0] * 1000, rows: [] }).rows.push([r[2], r[3], r[4], r[5]]); return a; }, {}))
  : rec.sae.filter((r) => r.s === stop && r.rows).map((r) => ({ t: r.t * 1000, rows: r.rows }))).sort((a, b) => a.t - b.t)
  // a lone census reading minutes before the series of a stop is not a poll of the app: only what follows the last gap over 4 min
  .filter((x, i, all) => all.slice(i + 1).every((y, k) => y.t - all[i + k].t <= 240000));
export const snapshots = (rec) => rec.gps.filter((g) => g.f).map((g) => ({ t: g.t * 1000, f: g.f.map((x) => [x[0].trim(), x[1], x[2] > 1e11 ? x[2] : x[2] * 1000, x[3], x[4]]) }));
const xml = (rows) => `<e>${rows.map((r) => `<bus><linea>${r[0]}</linea><destino><![CDATA[${r[1]}]]></destino><minutos>${r[2]}</minutos><horaLlegada>${r[3] ?? ''}</horaLlegada><error/></bus>`).join('')}</e>`;

export const legAt = (line, headsign, stop, ride, atMs, minStops = 0) => {
  const d = timetables().find((x) => x.line === line);
  const services = cal.dates[dayKey(atMs)] ?? [];
  const nowMin = (atMs - midnight(atMs)) / 60000;
  const p = d.patterns.find((q) => q.h === headsign && q.s.split(' ').slice(0, -1).includes(stop) && q.s.split(' ').length >= minStops && services.some((s) => d.starts[s]?.[d.patterns.indexOf(q)]));
  const all = p.s.split(' '); const b = all.indexOf(stop); const ids = all.slice(b, b + ride + 1); const off = p.o.split(' ').map(Number);
  const deps = [];
  d.patterns.forEach((q, i) => {
    const s = q.s.split(' '); const at = s.findIndex((_, k) => ids.every((x, n) => s[k + n] === x));
    if (at < 0) return;
    services.forEach((sv) => { let t = 0; (d.starts[sv]?.[i] ?? []).forEach((x) => { t += x; const m = t + Number(q.o.split(' ')[at]); if (m >= nowMin) deps.push({ atMin: m, live: false, line, headsign: q.h }); }); });
  });
  deps.sort((x, y) => x.atMin - y.atMin);
  const list = deps.slice(0, 4);
  const place = (id) => ({ kind: 'busStop', id, name: coords.get(id)?.stopName, coordinates: coords.get(id)?.coordinates });
  return { type: 'ride', mode: 'bus', lines: [line], headsign, from: place(stop), to: place(ids.at(-1)), stopIds: ids, stopNames: ids, departMin: list[0]?.atMin ?? nowMin, departLine: line, departHeadsign: list[0]?.headsign ?? headsign, arriveMin: (list[0]?.atMin ?? nowMin) + off[b + ids.length - 1] - off[b], stopOffsets: ids.map((_, k) => off[b + k] - off[b]), departures: list };
};

/** @returns every drawn state, one per second: { t, card, live, id, src, kind, along, min, shown, ended, why } */
export const simulate = async ({ rec, line, headsign, stop, ride = 6, from, to, minStops, view = 'trip', onTick }) => {
  const ans = answers(rec, stop); const snaps = snapshots(rec);
  const t0 = from ?? ans[0].t; const t1 = to ?? ans.at(-1).t + 60000;
  const leg = legAt(line, headsign, stop, ride, t0, minStops);
  const base = midnight(t0); const toMin = (ms) => (ms - base) / 60000; const toWall = (m) => base + m * 60000;
  const journey = { id: 'J', legs: [leg], leaveMin: leg.departMin, arriveMin: leg.arriveMin, totalMin: 0, transfers: 0, walkMetres: 0 };
  let trip = app.INITIAL_TRIP; let arrivals = {}; let prev = null; let run = null; let wall = t0; let lastSae = -1; let lastGps = -1; const out = [];
  app.clearBusGps();
  let rowsSeen = [];
  for (let now = t0; now <= t1; now += 1000) {
    Date.now = () => now;
    const a = ans.findLastIndex((x) => x.t <= now);
    if (a !== lastSae && a >= 0) {
      lastSae = a;
      const parsed = app.parseEmtArrivalXml(xml(ans[a].rows), new Date(ans[a].t));
      rowsSeen = parsed.filter((r) => r.line === line);
      arrivals = { [app.arrivalsKey(leg)]: parsed.map((r) => ({ atMin: toMin(r.targetTimestamp), line: r.line, headsign: r.destination, targetMs: r.targetTimestamp, seenMs: r.seenAt })) };
    }
    if ((now - t0) % 10000 < 1000) wall = now;
    const nowMin = toMin(wall);
    const live = app.liveJourney(journey, { nowMin, origin: { coordinates: leg.from.coordinates }, arrivals, locked: trip.held ?? undefined, trip: view === 'trip' ? app.tripOf(trip, journey) : undefined });
    if (view === 'trip') trip = app.advanceTrip(trip, live, { nowMin, wallMs: wall, fix: { position: leg.from.coordinates, accuracy: 5, fixAtMs: wall } });
    const step = view === 'trip' ? app.stepsOf(journey)[trip.cur] : null;
    const target = app.busMarkerTarget({ live, planned: journey, view: view === 'trip' ? 'trip' : 'detail', step, nowMs: wall, toWall, choiceKey: null, prev });
    prev = target;
    const shown = target && !target.gone ? target : null;
    if (!shown) run = null;
    else if (run?.id !== shown.id) {
      const route = await app.loadBusRoute({ stopIds: shown.stopIds }, { line: shown.line, headsign: shown.headsign, atMin: shown.atMin });
      run = { id: shown.id, route, rows: [], fixes: [], est: null, motion: app.newMotion(), gpsAt: -Infinity, last: null };
    }
    let est = null; let v = null;
    if (run?.route) {
      const g = snaps.findLastIndex((x) => x.t <= now);
      // asked every 30 s, or at once for a new run (busGps answers from its cache); the snapshot is the recorded one of that moment
      if (g >= 0 && (now - run.gpsAt >= 30000 && (g !== lastGps || run.gpsAt === -Infinity))) {
        lastGps = g; run.gpsAt = now;
        const body = JSON.stringify({ features: snaps[g].f.filter((x) => x[0] === line).map((x) => ({ properties: { linea: x[0], trayecto: x[1], fecha: x[2] }, geometry: { coordinates: [x[3], x[4]] } })) });
        const gps = await app.getLineGps(line, { fetchFn: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => body }) });
        run.gps = gps; run.fixes = app.fixesOnRoute(run.route, gps);
      }
      if (shown.row && run.rows.at(-1)?.seenMs !== shown.row.seenMs) run.rows.push(shown.row);
      if (run.rows.length > 5) run.rows.shift();
      run.est = app.estimateBus({ route: run.route, departure: { id: shown.id, scheduledMs: shown.scheduledMs }, rows: run.rows, fixes: run.fixes, nowMs: now, prev: run.est });
      const m = app.stepMotion(run.motion, run.est, { nowMs: now, dtMs: run.last == null ? Infinity : 1000, boardAlong: run.route.boardAlong, reduced: false });
      run.motion = m.mem; run.last = now; est = run.est; v = m.view;
    }
    const l = live.legs[0]; const card = app.plannedDeparture(l);
    const o = { t: now, card: card ? (card.atMin - nowMin) : null, live: Boolean(card?.live), id: target?.id ?? null, gone: Boolean(target?.gone), depart: l.departMin - nowMin, step: step?.kind, src: est?.source ?? null, kind: est?.kind ?? null, along: est?.along ?? null, min: est?.minutes ?? null, shown: v?.along ?? null, ended: est?.ended, board: run?.route?.boardAlong, fixes: run?.fixes ?? [], gps: run?.gps ?? [], sae: rowsSeen.map((r) => `${r.destination} ${Math.round(r.dueSeconds / 60)}`), fixAge: est?.fixAgeMs, faded: v?.faded, departures: l.departures, row: shown?.row };
    out.push(o); onTick?.(o);
  }
  Date.now = realNow;
  return { out, leg };
};

/** One line per change of what is drawn. */
export const brief = (out, extra = () => '') => {
  let key = '';
  const lines = [];
  for (const o of out) {
    const k = `${o.id}|${o.gone}|${o.src}|${o.kind}|${o.step}|${o.live}|${o.sae.join()}`;
    if (k === key) continue;
    key = k;
    lines.push(`${hms(o.t)} SAE[${o.sae.join('; ')}] card ${o.card == null ? `${o.depart.toFixed(1)} FROZEN (no row)` : `${o.card.toFixed(1)}${o.live ? ' live' : ' timetable'}`} | target ${o.id ?? 'none'}${o.gone ? ' gone' : ''} ${o.step ?? ''} | ${o.src ?? 'no run'} ${o.kind ?? ''} ${o.along == null ? '' : `${Math.round(o.board - o.along)} m to stop`} min ${o.min?.toFixed(1) ?? '-'} ${extra(o)}`);
  }
  return lines.join('\n');
};

const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; if (x >= xs.at(-1)) return ys.at(-1); let i = 1; while (xs[i] < x) i += 1; return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1)) * (ys[i] - ys[i - 1]); };
/** Why a tick with a fresh row (90 s) drew no GPS: a copy of the gates of busPosition.js, in its order, raw fixes (not moved on). */
export const whyNoGps = ({ route, row, fixes, nowMs, furthest }) => {
  const A = route.anchors; const mins = A.map((a) => a[1]); const al = A.map((a) => a[0]);
  const left = Math.max(0, (row.targetMs - nowMs) / 60000); const at = interp(route.boardAlong, al, mins);
  const fresh = fixes.filter((f) => nowMs - f.fixTimeMs <= 90000 && f.along <= route.boardAlong + 30);
  if (nowMs > row.targetMs + 20000) return 'ended';
  if (at - left < A[0][1] - 0.01) return fresh.length ? 'first-stop rule, a fresh fix exists' : 'first-stop rule, no fix';
  if (!fixes.length) return 'no GPS of this direction';
  if (!fresh.length) return 'no fresh fix before the stop';
  const search = interp(at - left, mins, al);
  const near = fresh.filter((f) => Math.abs(f.along - search) <= 800);
  if (!near.length) return 'DISAGREE: fix over 800 m from the search place';
  if (furthest != null && near.every((f) => f.along < furthest - 250)) return 'BACK_M: every near fix over 250 m behind the dot';
  if (near.length > 1) return 'AMBIGUOUS: 2 or more near fixes and none is followed';
  return 'other (moved-on edge)';
};
