// The pure parts of the speed gate (#370): reading the bench's result files into the table's measures, judging
// them, and deciding whether a push to main may go. scripts/benchCompare.mjs and scripts/pre_push_gate.mjs call these.

const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
export const medianOf = med;

// One bench output file (`--out`) of a group to {measure: value | null}. Null is a missing value, never a zero.
export function measuresFrom(group, out) {
  const rows = out?.rows ?? [];
  const one = (v) => (Number.isFinite(v) ? v : null);
  if (group === 'load') {
    const cold = rows.find((r) => r.net === 'slow4g' && r.visit === 'cold');
    const warm = rows.find((r) => r.net === 'slow4g' && r.visit === 'warm');
    const usable = (r) => (r && Number.isFinite(r.splashGone) && Number.isFinite(r.stations) ? Math.max(r.splashGone, r.stations) : null);
    return { usableCold: usable(cold), completeCold: one(cold?.mapSettled), usableWarm: usable(warm) };
  }
  if (group === 'tasks') {
    const done = (t) => one(rows.find((r) => r.task === t)?.done);
    const tap = done('metroStation');
    return { tapToArrivals: tap == null || !Number.isFinite(out.apiMs) ? null : tap - out.apiMs, nordBoard: done('renfeNord'), route: done('route'), search: done('search'), flightBoard: done('flights') };
  }
  if (group === 'render') {
    const r = rows.find((x) => x.variant === 'baseline');
    return { dragLate: one(r?.panLate), openLoad: one(r?.selBusyPct) };
  }
  if (group === 'session') {
    const at = (c) => rows.find((r) => r.cycle === c)?.nodes;
    return { growth: Number.isFinite(at(10)) && Number.isFinite(at(60)) ? (at(60) - at(10)) / 50 : null };
  }
  throw new Error(`unknown group ${group}`);
}

const margin = (spec, x) => (spec.marginAbs ?? (x * spec.marginPct) / 100);

// Two comparisons per measure. A missing value fails both: a gate that cannot read a number must not pass.
export function judge(oldV, newV, limits) {
  const lines = Object.entries(limits).map(([id, spec]) => {
    const o = oldV[id] ?? null; const n = newV[id] ?? null;
    const last = o == null || n == null ? false : n <= o + margin(spec, o);
    const fixed = n == null ? false : n <= spec.limit;
    return { id, label: spec.label, unit: spec.unit, old: o, new: n, allowed: o == null ? null : o + margin(spec, o), limit: spec.limit, vsLast: last, vsFixed: fixed, ok: last && fixed };
  });
  return { lines, pass: lines.every((l) => l.ok) };
}

export function table(result) {
  const f = (v) => (v == null ? 'missing' : String(Math.round(v * 100) / 100));
  const rows = result.lines.map((l) => `${l.label.padEnd(44)} ${f(l.old).padStart(9)} ${f(l.new).padStart(9)} ${f(l.allowed).padStart(9)} ${f(l.limit).padStart(9)}  ${l.unit.padEnd(5)} ${l.ok ? 'pass' : `FAIL (${[l.vsLast ? '' : 'against the last version', l.vsFixed ? '' : 'against the fixed limit'].filter(Boolean).join(' and ')})`}`);
  return ['Measure'.padEnd(44) + '      last       new   allowed     limit', ...rows, result.pass ? 'PASS' : 'FAIL'].join('\n');
}

export const isDoc = (f) => /\.md$/.test(f) || f.startsWith('docs/');
const ZERO = /^0+$/;

// Git's pre-push gives one line per ref: `<local ref> <local sha> <remote ref> <remote sha>`. Only a push to main
// is judged. `changed(a, b)` lists the files that differ (null when it cannot tell) and `passing` lists the commits
// that have a passing result file; both come from the caller so this stays pure.
export function decidePush(stdin, { passing, changed }) {
  const docsOnly = (a, b) => { const c = changed(a, b); return c != null && c.every(isDoc); };
  for (const line of stdin.split('\n').filter(Boolean)) {
    const [, local, remoteRef, remote] = line.trim().split(/\s+/);
    if (remoteRef !== 'refs/heads/main' || ZERO.test(local)) continue; // another branch, or a deletion
    if (!ZERO.test(remote) && docsOnly(remote, local)) continue; // this push changes documents only
    if (passing.some((m) => docsOnly(m, local))) continue; // measured, then only documents changed (the release commit)
    return { ok: false, message: `Push to main refused: no passing speed result for ${local.slice(0, 7)}. Run \`npm run bench -- compare\` (a documents-only change after the measured commit is fine).` };
  }
  return { ok: true };
}
