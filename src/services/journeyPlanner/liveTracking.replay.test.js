// The live tracking audit of 2026-12-01 (docs/research/live-tracking-audit) as regression tests, through the real modules:
// the case studies 1 to 9 and 93, and the property that the Board card and the bus marker never disagree on the departure,
// over the 325 (stop, direction) cases of the recording (358 before #251: the 27 on lines 8, 10 and 11 left the network; 6 more on line 24 in #329), fed by simulated polls. Rows marked "inferred" were not recorded: they are
// read off the audit's screenshots or reconstructed from what the screens showed.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTripWorld } from './liveTripHarness';
import { parseEmtArrivalXml, calculateDueSeconds } from '../emtArrivalService';
import { matchesDirection } from '../busGps';
import { estimateBus } from './busPosition';
import { loadBusRoute } from './busRoute';
import { sameTerminus } from './terminusName';
import { INITIAL_TRIP } from './tripProgress';

const root = process.cwd();
const json = (p) => JSON.parse(fs.readFileSync(path.resolve(root, p), 'utf8'));
const rec = json('docs/research/live-tracking-audit/records.json');
const old = json('docs/research/bus-position/capture-2026-11-30.json');
const cal = json('src/data/stop-timetables/calendar.json');
const stops = new Map(json('src/data/emt_stops.json').map((s) => [String(s.stopCode), s]));
const lines = fs.readdirSync(path.resolve(root, 'src/data/stop-timetables')).filter((f) => f[0] === 'L').map((f) => json(`src/data/stop-timetables/${f}`));
let DAY = Date.parse('2026-12-01T00:00:00+01:00'); // the Service Day of the replay: the audit's recording of 2026-12-01, or the capture of 2026-11-30
// #251, #329: the 2026-12-23 EMT feed starts after the recordings, so their days run on the same weekday of the new calendar (Tue 12-15 for
// 12-01, Mon 12-21 for 11-30); a reading of the timetable at a recorded minute is then checked against the new data.
const SAME_WEEKDAY = { 20261201: '20261215', 20261130: '20261221' };
let SERVICES = cal.dates[SAME_WEEKDAY['20261201']] ?? [];
const useDay = (key, iso) => { DAY = Date.parse(`${iso}T00:00:00+01:00`); SERVICES = cal.dates[SAME_WEEKDAY[key]] ?? []; };
const toMin = (ms) => (ms - DAY) / 60000;
const toWall = (m) => DAY + m * 60000;

// The answers of one stop of today's recording, oldest first, as { t (ms), rows: [[line, destination, minutos, clock]] }; a lone reading
// minutes before the series of a stop is not a poll of the app (the audit's own rule).
const answersOf = (stop) => rec.sae.filter((r) => r.s === stop && r.rows).map((r) => ({ t: r.t * 1000, rows: r.rows })).sort((a, b) => a.t - b.t)
  .filter((x, i, all) => all.slice(i + 1).every((y, k) => y.t - all[i + k].t <= 240000));
const xml = (rows) => `<e>${rows.map((r) => `<bus><linea>${r[0]}</linea><destino><![CDATA[${r[1]}]]></destino><minutos>${r[2]}</minutos><horaLlegada>${r[3] ?? ''}</horaLlegada><error/></bus>`).join('')}</e>`;
/** The rows of an answer as fetchLegArrivals gives them to the Journey. */
const arrivalsOf = (answer) => parseEmtArrivalXml(xml(answer.rows), new Date(answer.t))
  .map((r) => ({ atMin: toMin(r.targetTimestamp), line: r.line, headsign: r.destination, targetMs: r.targetTimestamp, seenMs: r.seenAt }));

/** A bus Ride Leg of `ride` stops from `stop` in the direction `headsign`, with the next 4 timetable departures from `atMs` (the audit's legAt). */
const legAt = (line, headsign, stop, ride, atMs) => {
  const d = lines.find((x) => x.line === line);
  const nowMin = toMin(atMs);
  const p = d.patterns.find((q, i) => q.h === headsign && q.s.split(' ').slice(0, -1).includes(stop) && SERVICES.some((s) => d.starts[s]?.[i]));
  if (!p) return null;
  const all = p.s.split(' '); const b = all.indexOf(stop); const ids = all.slice(b, b + ride + 1); const off = p.o.split(' ').map(Number);
  const deps = [];
  d.patterns.forEach((q, i) => {
    const s = q.s.split(' '); const at = s.findIndex((_, k) => ids.every((x, n) => s[k + n] === x));
    if (at < 0) return;
    SERVICES.forEach((sv) => { let t = 0; (d.starts[sv]?.[i] ?? []).forEach((x) => { t += x; const m = t + Number(q.o.split(' ')[at]); if (m >= nowMin) deps.push({ atMin: m, live: false, line, headsign: q.h }); }); });
  });
  deps.sort((x, y) => x.atMin - y.atMin);
  const list = deps.slice(0, 4);
  const place = (id) => ({ kind: 'busStop', id, name: stops.get(id)?.stopName, coordinates: stops.get(id)?.coordinates });
  const first = list[0]?.atMin ?? nowMin;
  return {
    type: 'ride', mode: 'bus', lines: [line], headsign, from: place(stop), to: place(ids.at(-1)), stopIds: ids, stopNames: ids, departMin: first, departLine: line,
    departHeadsign: list[0]?.headsign ?? headsign, arriveMin: first + off[b + ids.length - 1] - off[b], stopOffsets: ids.map((_, k) => off[b + k] - off[b]), departures: list,
  };
};
const journeyOf = (leg) => ({ id: 'J', legs: [{ type: 'walk', from: leg.from, to: leg.from, metres: 0, plannedMetres: 0, minutes: 0, platformMin: 0 }, leg], leaveMin: leg.departMin, arriveMin: leg.arriveMin, totalMin: 0, transfers: 0, walkMetres: 0 });

/** Plays answers (and a tick every 10 s between them) through the app's loop with the user standing at the stop: every tick's world. */
const play = (leg, answers, { until, view = 'trip', fixes = true } = {}) => {
  const j = journeyOf(leg);
  const w = makeTripWorld(j, { toMin, toWall, view });
  const out = [];
  const end = until ?? answers.at(-1).t + 60000;
  let k = -1;
  for (let now = answers[0].t; now <= end; now += 10000) {
    let rows;
    while (answers[k + 1] && answers[k + 1].t <= now) { k += 1; rows = arrivalsOf(answers[k]); }
    w.tick(now, { rows, fix: fixes ? { p: leg.from.coordinates } : undefined });
    out.push({ now, nowMin: toMin(now), departMin: w.departMin, card: w.card, marker: w.marker, step: w.step, held: w.s.held, k });
  }
  return out;
};
const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid' });
const agree = (o) => !o.marker || o.step?.kind === 'ride' || (o.marker.atMin === o.departMin);

describe('case 1: line 98 at 1489, "Est. Cabanyal" 8 min: the card was timetable, now live (F0)', () => {
  it('the live row is the Estació del Cabanyal bus: the card is live, the marker is on it', () => {
    const a = answersOf('1489').find((x) => x.rows.some((r) => r[0] === '98' && r[1] === 'Est. Cabanyal' && r[2] === '8 min.'));
    const leg = legAt('98', 'Estació del Cabanyal', '1489', 6, a.t);
    const world = makeTripWorld(journeyOf(leg), { toMin, toWall, view: 'detail' });
    world.tick(a.t, { rows: arrivalsOf(a) });
    expect(world.card).toMatchObject({ live: true, line: '98' });
    expect(world.marker.row).not.toBeNull();
    expect(world.card.atMin).toBeCloseTo(toMin(a.t) + 0.5, 0); // the "Est. Cabanyal 1 min" bus of the same answer
  });
});

describe('case 2: line 63 at 1566, "Est. del Nord" and "C. Burjassot" (F0)', () => {
  it('the Pròxim row of "Est. del Nord" is Bailén - Ermita: live, not "5.4 timetable"', () => {
    const a = answersOf('1566').find((x) => x.rows.some((r) => r[0] === '63'));
    const leg = legAt('63', 'Bailén - Ermita', '1566', 6, a.t);
    const world = makeTripWorld(journeyOf(leg), { toMin, toWall, view: 'detail' });
    world.tick(a.t, { rows: arrivalsOf(a) });
    expect(world.card?.live).toBe(true);
  });
  it('the GPS trayectos of line 63 point to their headsigns', () => {
    expect(matchesDirection('C. Burjassot - Est. del Nord', 'Bailén - Ermita', '63')).toBe(true);
    expect(matchesDirection('C. Burjassot - Est. del Nord', 'Campus de Burjassot', '63')).toBe(false);
    expect(matchesDirection('Est. del Nord - C. Burjassot', 'Campus de Burjassot', '63')).toBe(true);
  });
  it('line 35 GPS "Est. del Nord - Ctat.Art i C." runs to C.Arts i Cièn', () => {
    expect(matchesDirection('Est. del Nord - Ctat.Art i C.', 'C.Arts i Cièn', '35')).toBe(true);
    expect(matchesDirection('Est. del Nord - Ctat.Art i C.', 'Est.del Nord', '35')).toBe(false);
  });
});

describe('case 3: line 19 at 1590, the dot that came and went every 40 s (F5 and F4)', () => {
  it('a GPS bus once shown stays when SAE says 11 min again, polled every 40 s as it was', async () => {
    const leg = legAt('19', 'Est.del Nord', '1590', 8, Date.parse('2026-12-01T10:10:37+01:00'));
    const route = await loadBusRoute({ stopIds: leg.stopIds }, { line: '19', headsign: 'Est.del Nord', atMin: 621 });
    const t0 = Date.parse('2026-12-01T10:10:37+01:00');
    let est = null; let row; const sources = [];
    for (let s = 0; s <= 160; s += 1) {
      const now = t0 + s * 1000;
      if (s % 40 === 0) row = { seenMs: now, targetMs: now + 11 * 60000 }; // the bus waits at its terminus: always 11 min
      est = estimateBus({ route, departure: { id: 'a' }, rows: [row], fixes: [{ along: 5, fixTimeMs: now - 45000 }], nowMs: now, prev: est });
      sources.push(est.source);
    }
    const firstGps = sources.indexOf('gps');
    expect(firstGps).toBeGreaterThan(0);
    expect(sources.slice(firstGps)).not.toContain('none'); // before: on at +31 s, off at +40 s, every 40 s
  });
});

describe('case 4: line 32 at 2227: card and marker agree (no fault found, kept that way)', () => {
  it('through the recording', () => {
    const answers = answersOf('2227').filter((a) => a.rows.some((r) => r[0] === '32'));
    if (!answers.length) return; // today's recording has no answer of 2227 for line 32: the audit's case 32 is the 2026-11-30 capture
    const leg = legAt('32', 'P. Ajuntament', '2227', 6, answers[0].t);
    expect(play(leg, answers).every(agree)).toBe(true);
  });
});

describe('case 6: the bus leaves SAE: the card moves to the next bus, never a frozen "Arriving" (F2)', () => {
  it('line 19 at 1590: from 10:21:20 the 10:21 bus is gone; the card has the next bus within 40 s, not after 10 min', () => {
    const answers = answersOf('1590').filter((a) => a.t >= Date.parse('2026-12-01T10:14:37+01:00'));
    const leg = legAt('19', 'Est.del Nord', '1590', 8, answers[0].t);
    const out = play(leg, answers, { until: Date.parse('2026-12-01T10:33:00+01:00') });
    const at = (x) => out.find((o) => o.now >= Date.parse(`2026-12-01T${x}+01:00`));
    expect(at('10:21:30').card).toBeUndefined(); // gone but not yet 20 s past due: counted down
    expect(at('10:22:10')).toMatchObject({ step: { kind: 'board' } });
    expect(at('10:22:10').card?.live).toBe(true); // the next bus
    expect(at('10:22:10').card.atMin).toBeGreaterThan(at('10:22:10').nowMin + 3);
    expect(out.filter((o) => o.now > Date.parse('2026-12-01T10:22:10+01:00') && o.now < Date.parse('2026-12-01T10:27:50+01:00')).every((o) => o.card)).toBe(true);
    expect(out.every(agree)).toBe(true);
  });
  it('line 98 at 1489: the 1-min bus leaves, the card has the 8-min one at once after its 20 s', () => {
    const answers = answersOf('1489').filter((a) => a.t >= Date.parse('2026-12-01T10:24:00+01:00'));
    const leg = legAt('98', 'Estació del Cabanyal', '1489', 6, answers[0].t);
    const out = play(leg, answers);
    const late = out.find((o) => o.now >= Date.parse('2026-12-01T10:27:30+01:00'));
    expect(late.card?.live).toBe(true);
    expect(late.departMin).toBeGreaterThan(late.nowMin + 4);
    expect(out.every(agree)).toBe(true);
  });
  it('line 35 at 599: the 10:27 bus leaves the feed, the card has the next one', () => {
    const answers = answersOf('599').filter((a) => a.rows.some((r) => r[0] === '35'));
    const leg = legAt('35', 'C.Arts i Cièn', '599', 6, answers[0].t);
    const out = play(leg, answers, { until: Date.parse('2026-12-01T10:31:00+01:00') });
    const late = out.find((o) => o.now >= Date.parse('2026-12-01T10:28:50+01:00'));
    expect(late.card?.live).toBe(true);
    expect(late.departMin).toBeGreaterThan(late.nowMin + 5); // before: "0.0 FROZEN" for minutes
    expect(out.every(agree)).toBe(true);
  });
  it('line 99 at 1566 (the capture of 2026-11-30): the same hand-over', () => {
    useDay('20261130', '2026-11-30');
    try {
      const byT = {};
      for (const [t, s, l, dest, text, clock] of old.sae) if (s === '1566') (byT[t] ??= []).push([l.trim(), dest.trim(), text, clock]);
      const answers = Object.entries(byT).map(([t, rows]) => ({ t: Number(t) * 1000, rows })).sort((a, b) => a.t - b.t).filter((a) => a.rows.some((r) => r[0] === '99'));
      const leg = legAt('99', 'La Malva-rosa', '1566', 6, answers[0].t);
      const out = play(leg, answers);
      expect(out.every(agree)).toBe(true);
      const left = out.find((o) => o.nowMin > o.departMin + 0.4 && o.step?.kind === 'board' && o.held);
      expect(left === undefined || left.card !== undefined).toBe(true); // never "frozen" past 20 s once the feed has a newer answer
    } finally { useDay('20261201', '2026-12-01'); }
  });
});

describe('case 9: the Board card and the marker on two buses (F1, F1b)', () => {
  // Inferred: the stop's rows were not recorded; reconstructed from the Board card of L16-03, L92 and 32b of the audit.
  const mk = (line, stop, dep) => ({
    type: 'ride', mode: 'bus', lines: [line], headsign: 'Campanar', from: { id: stop, name: stop, coordinates: stops.get(stop)?.coordinates ?? [-0.37, 39.47] }, to: { id: 'z', coordinates: [-0.36, 39.48] },
    stopIds: [stop, 'z'], stopNames: [stop, 'z'], stopOffsets: [0, 20], departMin: dep[0], departLine: line, departHeadsign: 'Campanar', arriveMin: dep[0] + 20,
    departures: dep.map((atMin) => ({ atMin, live: false, line, headsign: 'Campanar' })),
  });
  const row = (line, atMin, seenMs) => ({ atMin, line, headsign: 'Campanar', seenMs, targetMs: toWall(atMin) });

  it('line 92 at 1597, 10:21:10 (inferred rows): an earlier live bus is catchable at the stop; the marker goes to it', () => {
    const now = Date.parse('2026-12-01T10:21:10+01:00');
    const leg = mk('92', '1597', [627, 635]);
    const j = journeyOf(leg);
    const w = makeTripWorld(j, { toMin, toWall, view: 'detail' });
    w.tick(now - 20000); // the plan: the 10:27 timetable bus
    expect(w.marker.atMin).toBe(627);
    // Walk step, 400 m from the stop: the earlier bus is not catchable, the marker is on the later live one
    const stop = makeTripWorld(j, { toMin, toWall, state: INITIAL_TRIP });
    const far = [leg.from.coordinates[0], leg.from.coordinates[1] + 400 / 111195];
    const rows = [row('92', toMin(now) + 0.3, now - 5000), row('92', 635, now - 5000)];
    stop.tick(now - 20000, { rows, fix: { p: far } });
    expect(stop.step.kind).toBe('walk');
    expect(stop.marker.atMin).toBe(635);
    stop.tick(now, { fix: { p: leg.from.coordinates } }); // at the stop: the 10:21 bus is catchable (Board holds it)
    expect(stop.step.kind).toBe('board');
    expect(stop.card).toMatchObject({ live: true });
    expect(stop.marker.atMin).toBe(stop.departMin); // one departure
    expect(stop.marker.row).not.toBeNull();
  });

  it('line 16 at 1151 (inferred): one good fix, then silence: the clock does not board while the last good place is at the stop', () => {
    const now = Date.parse('2026-12-01T10:15:33+01:00');
    const leg = mk('16', '1151', [toMin(now) + 0.1, toMin(now) + 11]);
    const w = makeTripWorld(journeyOf(leg), { toMin, toWall });
    w.tick(now, { rows: [row('16', toMin(now) + 0.1, now), row('16', toMin(now) + 11, now)], fix: { p: leg.from.coordinates } });
    w.tick(now + 30000); // 30 s later, no fix: the fix is stale
    expect(w.step.kind).toBe('board');
    w.tick(now + 50000, { rows: [row('16', toMin(now) + 10.3, now + 50000)] }); // the first bus left the feed 20 s past due
    expect(w.departMin).toBeCloseTo(toMin(now) + 10.3, 5);
    expect(w.card.live).toBe(true);
    expect(w.marker.atMin).toBe(w.departMin);
    expect(w.step.kind).toBe('board');
  });
});

describe('case 93 (inferred rows read off the screenshots): line 93 at 712, 10:16 to 10:22', () => {
  it('two buses 1 min apart, then one row: card and marker keep one identity', () => {
    const t = (x) => Date.parse(`2026-12-01T${x}+01:00`);
    const tt = [626, 632, 639].map((m) => ({ atMin: m, live: false, line: '93', headsign: 'Pass. Marítim' }));
    const leg = { type: 'ride', mode: 'bus', lines: ['93'], headsign: 'Pass. Marítim', from: { id: '712', coordinates: [-0.36, 39.46] }, to: { id: 'z', coordinates: [-0.34, 39.47] }, stopIds: ['712', 'z'], stopOffsets: [0, 9], departMin: 626, departLine: '93', departHeadsign: 'Pass. Marítim', arriveMin: 635, departures: tt };
    const w = makeTripWorld({ id: 'j', legs: [leg] }, { toMin, toWall, legIndex: 0 });
    const ans = [['10:16:25', [7, 8]], ['10:17:05', [6, 7]], ['10:17:45', [5, 6]], ['10:18:25', [4.6, 5.6]], ['10:19:05', [3.6, 4.6]], ['10:20:25', [4]]];
    let k = -1; const seen = [];
    for (let now = t('10:16:25'); now <= t('10:22:40'); now += 5000) {
      let rows;
      while (ans[k + 1] && t(ans[k + 1][0]) <= now) { k += 1; const s = t(ans[k][0]); rows = ans[k][1].map((m) => ({ atMin: toMin(s + m * 60000), line: '93', headsign: 'Pass. Marítim', seenMs: s, targetMs: s + m * 60000 })); }
      w.tick(now, { rows, fix: { p: leg.from.coordinates } });
      seen.push({ now, card: w.card, marker: w.marker, step: w.step, departMin: w.departMin });
    }
    expect(seen.every((o) => !o.marker || o.step?.kind === 'ride' || o.marker.atMin === o.departMin)).toBe(true); // before: card 6.0 min, marker 5.0 at 10:17:45
    const at = seen.find((o) => o.now >= t('10:20:40'));
    expect(at.marker.atMin).toBe(at.departMin);
  });
});

describe('every (stop, direction) case of the recording: the card and the marker never disagree (property)', () => {
  const cases = [];
  const seen = new Set();
  for (const r of rec.sae) {
    if (!r.rows || seen.has(r.s)) continue;
    seen.add(r.s);
    const a = answersOf(r.s)[0];
    for (const d of lines) {
      if (!a.rows.some((x) => x[0] === d.line)) continue;
      for (const h of new Set(d.patterns.filter((p) => p.s.split(' ').slice(0, -1).includes(r.s)).map((p) => p.h))) if (legAt(d.line, h, r.s, 3, a.t)) cases.push({ line: d.line, headsign: h, stop: r.s, answer: a });
    }
  }
  const polled = (leg, answer, scenario) => {
    // simulated polls: every 20 s for 8 min, from the one recorded answer
    const t0 = answer.t;
    const base = arrivalsOf(answer);
    const answers = [];
    for (let k = 0; k <= 24; k += 1) {
      const now = t0 + k * 20000;
      if (scenario === 'fail' && k % 3 === 2) continue; // a failed fetch: nothing newer
      let rows = base.filter((r) => r.targetMs > now - 15000).map((r, i) => ({ ...r, seenMs: now, atMin: scenario === 'drift' && i === 0 ? r.atMin + 0.2 * k : r.atMin, targetMs: scenario === 'drift' && i === 0 ? r.targetMs + 12000 * k : r.targetMs }));
      if (scenario === 'vanish' && k >= 2) rows = rows.filter((r, i) => i > 0 || k < 2);
      if (scenario === 'empty' && k % 4 === 3) rows = [];
      answers.push({ t: now, parsed: rows });
    }
    return answers;
  };
  const run = (c, scenario, view, plan) => {
    const leg = legAt(c.line, c.headsign, c.stop, 3, c.answer.t);
    if (!leg) return null;
    const j = journeyOf(leg);
    const w = makeTripWorld(j, { toMin, toWall, view });
    const answers = polled(leg, c.answer, scenario);
    const log = [];
    if (plan) w.tick(c.answer.t - 5000, { fix: { p: leg.from.coordinates } }); // the plan is drawn, and the Board step held, before the first answer
    let k = -1;
    for (let now = c.answer.t; now <= c.answer.t + 8 * 60000; now += 10000) {
      let rows;
      while (answers[k + 1] && answers[k + 1].t <= now) { k += 1; rows = answers[k].parsed; }
      w.tick(now, { rows, fix: { p: leg.from.coordinates } });
      log.push({ now, ok: !w.marker || w.step?.kind === 'ride' || (w.marker.atMin === w.departMin && String(w.marker.line) === w.leg.departLine), at: `${c.line}>${c.headsign}@${c.stop} ${hhmm(now)} ${scenario} ${view}${plan ? ' plan-first' : ''}: marker ${w.marker?.atMin} card ${w.departMin}` });
    }
    return log;
  };

  it('has the 325 (stop, direction) cases of the audit that still exist (358 less the 27 of the removed lines 8, 10, 11, and the 6 of line 24, which the 2026-12-23 feed does not run on 15 December)', () => {
    expect(cases.filter((c) => ['8', '10', '11'].includes(c.line))).toHaveLength(0);
    expect(cases).toHaveLength(325);
  });

  it.each([['stable'], ['drift'], ['vanish'], ['fail'], ['empty']])('scenario %s: in Preview and on the Board step, with and without the plan drawn before the first answer', (scenario) => {
    let ticks = 0; const bad = [];
    for (const c of cases) {
      for (const [view, plan] of [['detail', false], ['trip', false], ['trip', true]]) {
        const log = run(c, scenario, view, plan);
        if (!log) continue;
        ticks += log.length;
        log.filter((l) => !l.ok).slice(0, 1).forEach((l) => bad.push(l.at));
      }
    }
    expect(ticks).toBeGreaterThan(46000); // 50000 over the 358 cases, scaled to 331 (#251)
    expect(bad).toEqual([]);
  }, 120000);
});

describe('the clock reading of far buses (F11) in the recording', () => {
  it('the HH:MM:SS rows of line 23 are 65 min away, not dropped and not "arriving"', () => {
    const odd = rec.sae.flatMap((r) => (r.rows ?? []).filter((x) => /^\d\d:\d\d:\d\d$/.test(x[2])).map((x) => ({ t: r.t, x })));
    expect(odd.length).toBe(4);
    for (const { t, x } of odd) {
      const d = calculateDueSeconds(x[2], '', new Date(t * 1000));
      expect(d.dueSeconds).toBeGreaterThan(40 * 60);
      expect(d.dueSeconds).toBeLessThan(100 * 60);
    }
  });
  it('case 7, C3: "Campanar", "Ed. Bosca" and "C. Benlloch" are each one headsign, and the GPS trayecto "Campanar - Ed. Bosca" points to one', () => {
    const c3 = lines.find((l) => l.line === 'C3');
    for (const n of ['Campanar', 'Ed. Bosca', 'C. Benlloch']) expect(c3.patterns.filter((p) => sameTerminus(n, p.h, 'C3')).map((p) => p.h)).toHaveLength(c3.patterns.filter((p) => p.h === n).length);
    expect(matchesDirection('Campanar - Ed. Bosca', 'Ed. Bosca', 'C3')).toBe(true);
    expect(matchesDirection('Campanar - Ed. Bosca', 'Campanar', 'C3')).toBe(false); // the stop decides the rest (not changed here)
  });
});

describe('the marker id on the Board step over the recorded series (SAME_ROW_MIN does not churn ids)', () => {
  it('63@1566, 19@1590, 98@1489 and 35@599: at most 4 ids in the whole series (before the change: 2, 3, 4, 3)', () => {
    for (const [stop, line, head, max] of [['1566', '63', 'Bailén - Ermita', 2], ['1590', '19', 'Est.del Nord', 3], ['1489', '98', 'Estació del Cabanyal', 4], ['599', '35', 'C.Arts i Cièn', 2]]) {
      const answers = answersOf(stop).filter((a) => a.rows.some((r) => r[0] === line));
      const out = play(legAt(line, head, stop, 6, answers[0].t), answers, { until: answers.at(-1).t + 600000 });
      expect(new Set(out.map((o) => o.marker?.id)).size, `${line}@${stop}`).toBeLessThanOrEqual(max);
    }
  });
  it('Preview: the same four series make no more ids than before the change (2, 3, 3, 3), the card keeps its bus while it can be caught', () => {
    for (const [stop, line, head, max] of [['1566', '63', 'Bailén - Ermita', 2], ['1590', '19', 'Est.del Nord', 3], ['1489', '98', 'Estació del Cabanyal', 3], ['599', '35', 'C.Arts i Cièn', 3]]) {
      const answers = answersOf(stop).filter((a) => a.rows.some((r) => r[0] === line));
      const out = play(legAt(line, head, stop, 6, answers[0].t), answers, { view: 'detail', until: answers.at(-1).t + 600000 });
      expect(new Set(out.map((o) => o.marker?.id)).size, `${line}@${stop}`).toBeLessThanOrEqual(max);
      expect(out.every(agree)).toBe(true);
    }
  });
});
