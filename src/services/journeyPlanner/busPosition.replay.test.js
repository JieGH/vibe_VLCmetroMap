// Replay of the recording of 2026-11-30 (docs/research/bus-position): 10 lines, 52 stops, 6.5 min, 25 GPS snapshots and
// the live arrival rows of every stop, through the real loadBusRoute, matchesDirection and estimateBus. The recording is
// 350 KB: it stays in docs and is read here, not copied.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { estimateBus } from './busPosition';
import { busMarkerTarget } from './busMarkerTarget';
import { stepMotion, newMotion } from '../../utils/busMarkerMotion';
import { loadBusRoute, fixesOnRoute } from './busRoute';
import { sameTerminus } from './terminusName';
import { matchesDirection } from '../busGps';

const capture = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/research/bus-position/capture-2026-11-30.json'), 'utf8'));
const timetableDir = path.resolve(process.cwd(), 'src/data/stop-timetables');
const timetable = (line) => JSON.parse(fs.readFileSync(path.join(timetableDir, `L${line}.json`), 'utf8'));

const STEP_MS = 5000;
const MIN_ROWS = 4; // a departure needs this many readings to be worth replaying
const SAME_BUS_S = 150; // a row this close to the last one of a departure is the same departure

// Most snapshots label their fix time one hour ahead (ADR-0014): the median fecha says which. The fix time is in the clock of the recording.
const snapshots = capture.gps.map((snap) => {
  const fechas = snap.f.map((f) => f[2]).sort((a, b) => a - b);
  const offset = fechas[Math.floor(fechas.length / 2)] - snap.t > 1800 ? 3600 : 0;
  return {
    atMs: snap.t * 1000,
    rows: snap.f.map(([line, trayecto, fecha, lng, lat]) => ({ line, trayecto, lonLat: [lng, lat], fixTimeMs: Math.min((fecha - offset) * 1000, snap.t * 1000) })),
  };
});
const lastSnapshot = (nowMs) => snapshots.findLast((s) => s.atMs <= nowMs) ?? null;

// "3 min." -> 180 s, "Pròxim" -> 30 s as the app reads it; a clock time or an empty text is skipped.
const dueSeconds = (text) => {
  const min = /^(\d+)\s*min/.exec(text);
  if (min) return Number(min[1]) * 60;
  return /^pr[oòó]xim/i.test(text) ? 30 : null;
};

// The answers of one stop for one line and direction, and the departures followed through them: a row near the last row of a departure is the same bus.
const answersAt = (line, stop, headsign) => {
  const polls = new Map();
  for (const [t, s, l, dest, text] of capture.sae) {
    if (s !== stop) continue;
    if (!polls.has(t)) polls.set(t, []);
    const due = l === line && sameTerminus(dest, headsign) ? dueSeconds(text) : null;
    if (due != null) polls.get(t).push({ seenMs: t * 1000, targetMs: (t + due) * 1000 });
  }
  const tracks = [];
  const answers = [];
  let live = [];
  for (const t of [...polls.keys()].sort((a, b) => a - b)) {
    const next = [];
    for (const row of polls.get(t).sort((a, b) => a.targetMs - b.targetMs)) {
      const near = live.filter((d) => !next.includes(d)).map((d) => ({ d, gap: Math.abs(d.rows.at(-1).targetMs - row.targetMs) })).sort((a, b) => a.gap - b.gap)[0];
      const dep = near && near.gap <= SAME_BUS_S * 1000 ? near.d : { rows: [] };
      if (!dep.rows.length) tracks.push(dep);
      dep.rows.push(row);
      row.track = dep;
      next.push(dep);
    }
    live = next;
    answers.push({ atMs: t * 1000, rows: polls.get(t) });
  }
  return { tracks, answers };
};
// Every (line, stop, direction) of the recording that has a route, with its departures.
const cases = async () => {
  const out = [];
  const lines = new Set(capture.sae.map((r) => r[2]));
  for (const line of lines) {
    let data;
    try { data = timetable(line); } catch { continue; }
    for (const stop of new Set(capture.sae.filter((r) => r[2] === line).map((r) => r[1]))) {
      for (const headsign of new Set(data.patterns.map((p) => p.h))) {
        const pattern = data.patterns.find((p) => p.h === headsign && p.s.split(' ').slice(0, -1).includes(stop));
        if (!pattern) continue;
        const ids = pattern.s.split(' ');
        const { tracks, answers } = answersAt(line, stop, headsign);
        const departures = tracks.filter((d) => d.rows.length >= MIN_ROWS);
        if (!departures.length) continue;
        const route = await loadBusRoute({ stopIds: ids.slice(ids.indexOf(stop), ids.indexOf(stop) + 2) }, { line, headsign, atMin: null });
        if (route) out.push({ line, stop, headsign, route, departures, answers, stopIds: ids.slice(ids.indexOf(stop), ids.indexOf(stop) + 2) });
      }
    }
  }
  return out;
};

// Steps the clock over each departure's readings and keeps every result.
const replay = (all) => {
  const runs = [];
  const fixCache = new Map();
  all.forEach(({ line, stop, headsign, route, departures }) => departures.forEach((dep, n) => {
    let prev = null;
    const results = [];
    const lastSeen = dep.rows.at(-1).seenMs;
    for (let nowMs = dep.rows[0].seenMs; nowMs <= lastSeen + 60000; nowMs += STEP_MS) {
      const snap = lastSnapshot(nowMs);
      const key = `${line}|${stop}|${headsign}|${snapshots.indexOf(snap)}`;
      if (snap && !fixCache.has(key)) fixCache.set(key, fixesOnRoute(route, snap.rows.filter((r) => r.line === line)));
      const rows = dep.rows.filter((r) => r.seenMs <= nowMs);
      const fixes = snap ? fixCache.get(key) : [];
      prev = estimateBus({ route, departure: { id: `${line}|${stop}|${headsign}|${n}` }, rows, fixes, nowMs, prev });
      results.push({ nowMs, result: prev, row: rows.at(-1), fixes, snap });
    }
    runs.push({ line, stop, headsign, route, results });
  }));
  return runs;
};

// The trayecto values of the recorded GPS lines against the headsigns of their patterns: how many match one, none or both.
const directionTable = () => {
  const dir = { lines: 0, one: 0, none: [], both: [] };
  for (const line of new Set(capture.gps.flatMap((s) => s.f.map((f) => f[0])))) {
    let heads;
    try { heads = [...new Set(timetable(line).patterns.map((p) => p.h))]; } catch { continue; }
    dir.lines += 1;
    for (const trayecto of new Set(capture.gps.flatMap((s) => s.f.filter((f) => f[0] === line).map((f) => f[1])))) {
      const hit = heads.filter((h) => matchesDirection(trayecto, h));
      if (hit.length === 1) dir.one += 1; else dir[hit.length ? 'both' : 'none'].push(`${line} "${trayecto}" -> [${hit.join(' | ')}] of [${heads.join(' | ')}]`);
    }
  }
  return dir;
};

// What is drawn: each run's results through the motion, as the hook does (a frame per step).
const drawn = (run) => {
  let mem = newMotion();
  return run.results.map(({ nowMs, result }, i) => {
    const step = stepMotion(mem, result, { nowMs, dtMs: STEP_MS, boardAlong: run.route.boardAlong, reduced: false });
    mem = step.mem;
    return { view: step.view, before: run.results[i - 1]?.result.maxAlong ?? 0, result };
  });
};

let runs;
let allCases;
beforeAll(async () => { allCases = await cases(); runs = replay(allCases); });

describe('replay of the recording of 2026-11-30', () => {
  it('replays a real number of departures', () => {
    expect(runs.length).toBeGreaterThan(50);
    expect(new Set(runs.map((r) => r.line)).size).toBeGreaterThan(8);
    expect(runs.flatMap((r) => r.results).filter((x) => x.result.source === 'gps').length).toBeGreaterThan(100);
  });

  it('never moves a dot backwards within a departure', () => {
    for (const { results } of runs) {
      let highest = -1;
      for (const { result } of results) {
        if (result.along == null) continue;
        expect(result.along).toBeGreaterThanOrEqual(highest - 1e-6);
        highest = result.along;
      }
    }
  });

  it('never draws a dot or a stretch past the boarding stop', () => {
    for (const { route, results } of runs) {
      for (const { result } of results) {
        if (result.along != null) expect(result.along).toBeLessThanOrEqual(route.boardAlong + 1e-6);
        if (result.stretch) expect(result.stretch[1]).toBeLessThanOrEqual(route.boardAlong + 1e-6);
      }
    }
  });

  it('gives no GPS position without a live row of the departure', () => {
    for (const { results } of runs) {
      for (const { result, row, nowMs } of results.filter((x) => x.result.source === 'gps')) {
        expect(row).toBeDefined();
        expect(result.ended).toBe(false);
        expect(nowMs - row.seenMs).toBeLessThanOrEqual(600000);
        expect(nowMs).toBeLessThanOrEqual(row.targetMs + 20000);
      }
    }
  });

  it('puts a GPS dot within 15 m of the stop, with over 30 s left, only where the raw fix is', () => {
    for (const { route, results } of runs) {
      for (const { result, row, nowMs, fixes } of results.filter((x) => x.result.source === 'gps' && x.row)) {
        if (row.targetMs - nowMs <= 30000 || result.along < route.boardAlong - 15) continue;
        expect(fixes.some((f) => f.along >= route.boardAlong - 15)).toBe(true);
      }
    }
  });

  it('shows a dot at the stop with over 30 s left, without GPS, only as the held place of a fix that was there', () => {
    for (const { route, results } of runs) {
      for (const { result, row, nowMs } of results.filter((x) => x.result.source !== 'gps' && x.result.along != null && x.row)) {
        if (row.targetMs - nowMs > 30000 && result.along >= route.boardAlong - 15) expect(result.held).toBe(true);
      }
    }
  });

  it('matches no trayecto of a recorded line to two directions', () => {
    expect(directionTable().both).toEqual([]);
  });

  it('the bus marker target changes its id only when the followed bus vanished or ended, never to a sibling of the same answer', () => {
    const ids = followIds(runs.length ? allCases : []);
    expect(ids.steps).toBeGreaterThan(1000);
    expect(ids.violations).toEqual([]);
  });

  it('the drawn stretch never has its tail go back, is never crossed, and never passes the stop', () => {
    for (const run of runs) {
      let tail = -1;
      for (const { view } of drawn(run)) {
        if (!view.stretch) continue;
        expect(view.stretch[0]).toBeGreaterThanOrEqual(tail - 1e-6);
        expect(view.stretch[0]).toBeLessThanOrEqual(view.stretch[1] + 1e-6);
        expect(view.stretch[1]).toBeLessThanOrEqual(run.route.boardAlong + 1e-6);
        tail = view.stretch[0];
      }
    }
  });

  it('follows its own bus: a GPS dot is always built on a fix that is there or was', () => {
    for (const { results } of runs) {
      for (const { result, fixes } of results.filter((x) => x.result.source === 'gps')) {
        expect(fixes.some((f) => f.along === result.gpsRef)).toBe(true);
      }
    }
  });
});

// The Journey of a user who looks at each stop through the recording: the live Journey as liveJourney leaves it in Preview (the first
// departure not yet gone is the chosen one), fed answer by answer. Ids may only change when the followed bus has vanished or ended.
const followIds = (all) => {
  const out = { steps: 0, changes: 0, violations: [], tombstones: 0 };
  for (const { line, headsign, stopIds, answers } of all) {
    let prev = null;
    let held = null; // the last departure the Journey showed, kept when no row is left
    for (let k = 0; k < answers.length; k += 1) {
      const end = answers[k + 1]?.atMs ?? answers[k].atMs + 90000;
      for (let nowMs = answers[k].atMs + 1000; nowMs < end; nowMs += STEP_MS) {
        const now = nowMs / 60000;
        const departures = answers[k].rows.map((r) => ({ atMin: r.targetMs / 60000, line, headsign, live: true, seenMs: r.seenMs, targetMs: r.targetMs, entry: r }));
        const chosen = departures.find((d) => d.atMin >= now) ?? departures.at(-1) ?? held;
        if (!chosen) continue;
        held = chosen;
        const leg = { type: 'ride', mode: 'bus', lines: [line], headsign, stopIds, departMin: chosen.atMin, departLine: line, departHeadsign: headsign, departures };
        const journey = { id: 'replay', legs: [leg] };
        const next = busMarkerTarget({ live: journey, planned: null, view: 'detail', step: null, nowMs, toWall: (m) => m * 60000, prev });
        out.steps += 1;
        if (prev && next && next.id !== prev.id) {
          out.changes += 1;
          // A violation: the Journey still points at the bus that was followed, and it is neither vanished nor over.
          const followed = answers.flatMap((x) => x.rows).find((x) => x.seenMs === prev.row?.seenMs && x.targetMs === prev.row?.targetMs)?.track;
          const here = answers[k].rows.filter((r) => r.track === followed).at(-1);
          if (followed && chosen.entry?.track === followed && here && here.targetMs + 20000 >= nowMs) out.violations.push(`${line} ${headsign} at ${Math.round((nowMs - answers[0].atMs) / 1000)} s`);
        }
        if (next?.gone && !prev?.gone) out.tombstones += 1;
        if (next) prev = next;
      }
    }
  }
  return out;
};

// Figures for the report: REPLAY_REPORT=1 npx vitest run src/services/journeyPlanner/busPosition.replay.test.js
describe.runIf(process.env.REPLAY_REPORT)('report', () => {
  it('prints the figures', () => {
    const all = runs.flatMap((r) => r.results.map((x) => ({ ...x, route: r.route, run: r })));
    const bySource = {};
    for (const { result } of all) bySource[result.source] = (bySource[result.source] ?? 0) + 1;
    // with over 30 s left and the dot within 15 m of the stop, by source
    const nearStop = {};
    for (const { result, row, nowMs, route, fixes } of all) {
      if (result.along == null || !row || row.targetMs - nowMs <= 30000 || result.along < route.boardAlong - 15) continue;
      const raw = fixes.some((f) => f.along >= route.boardAlong - 15);
      const k = `${result.source}${raw ? ' (raw fix there)' : ''}${result.held ? ' held' : ''}${result.source === 'arrival' && !raw ? ` ${result.minutes.toFixed(2)}min` : ''}`;
      nearStop[k] = (nearStop[k] ?? 0) + 1;
    }
    // forward jumps over 300 m between consecutive GPS results
    let pairs = 0;
    let jumps = 0;
    let toGps = 0;
    for (const r of runs) {
      r.results.slice(1).forEach((x, i) => {
        const a = r.results[i].result;
        if (x.result.source !== 'gps' || a.along == null) return;
        if (a.source === 'gps') { pairs += 1; if (x.result.along - a.along > 300) jumps += 1; } else if (x.result.along - a.along > 300) toGps += 1;
      });
    }
    // dots 5 min out or less against the nearest fix of a snapshot taken after the moment, from fixes dated within 15 s of it
    const share = {};
    for (const { result, nowMs, run } of all) {
      if (!['gps', 'arrival'].includes(result.source) || result.minutes > 5 || result.along == null) continue;
      const later = snapshots.filter((s) => s.atMs > nowMs && s.atMs < nowMs + 120000)
        .flatMap((s) => fixesOnRoute(run.route, s.rows.filter((r) => r.line === run.line)))
        .filter((f) => Math.abs(f.fixTimeMs - nowMs) <= 15000);
      if (!later.length) continue;
      const d = Math.min(...later.map((f) => Math.abs(f.along - result.along)));
      share[result.source] ??= { n: 0, within300: 0 };
      share[result.source].n += 1;
      if (d <= 300) share[result.source].within300 += 1;
    }
    const dir = directionTable();
    const ids = followIds(allCases);
    const median = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
    const lengths = runs.flatMap((r) => drawn(r)).filter((d) => d.view.stretch);
    const stretchM = {
      steps: lengths.length,
      medianAfter: Math.round(median(lengths.map((d) => d.view.stretch[1] - d.view.stretch[0]))),
      // the old rule: the start pushed up to the furthest dot of the step before
      medianBefore: Math.round(median(lengths.map((d) => Math.max(0, d.view.stretch[1] - Math.max(d.result.stretch[0], d.before))))),
    };
    console.info(JSON.stringify({ stretchM,  identity: { steps: ids.steps, idChanges: ids.changes, violations: ids.violations, tombstones: ids.tombstones }, departures: runs.length, steps: all.length, bySource, nearStopOver30s: nearStop, gpsToGpsPairs: pairs, forwardJumpsOver300: jumps, toGpsJumpsOver300: toGps, dotsWithin300OfLaterFix: share, directions: { lines: dir.lines, exactlyOne: dir.one, none: dir.none, both: dir.both } }, null, 1));
  });
});
