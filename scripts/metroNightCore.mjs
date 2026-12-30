// The pure part of record_metro_night.mjs (#494): the saved rows in, what FGV said per half hour out.
export const ALL_NIGHT = /ininterrump|ininterromput|sense interrupci/i;

const halfHour = (t) => Math.floor(t / 1800000) * 1800000;

// rows: one Station's { t, status, body } and { t, error }. lines: the Station's own, so a Line without trains shows as 0.
export function summarise(rows, lines) {
  const answers = rows.filter((r) => r.status === 200 && Array.isArray(r.body?.previsiones));
  const all = new Set(lines.map(String));
  const trainsOf = (r) => r.body.previsiones.flatMap((p) => (p.trains ?? []).map((x) => ({ ...x, line: String(p.line ?? p.line_id) })));
  for (const r of answers) for (const x of trainsOf(r)) all.add(x.line);
  const slots = [...new Set(answers.map((r) => halfHour(r.t)))].sort((a, b) => a - b);
  return [...all].sort((a, b) => a - b).flatMap((line) => slots.map((slot) => {
    const inSlot = answers.filter((r) => halfHour(r.t) === slot);
    const trains = inSlot.map((r) => trainsOf(r).filter((x) => x.line === line));
    const flat = trains.flat();
    return {
      line, slot, answers: inSlot.length, withTrains: trains.filter((x) => x.length).length,
      minSeconds: flat.length ? Math.min(...flat.map((x) => x.seconds)) : null,
      vehicles: new Set(flat.map((x) => x.vehicle)).size,
    };
  }));
}

// rows: notice.jsonl's { t, notices }, saved only on a change. goneAt: the first saved list without it, after it was seen.
export function allNightSeen(rows) {
  let first = null; let goneAt = null;
  for (const r of rows) {
    const has = r.notices.some((n) => Object.values(n.texts ?? {}).some((x) => ALL_NIGHT.test(`${x.title} ${x.body}`)));
    if (has) { first ??= r.t; goneAt = null; } else if (first !== null) goneAt ??= r.t;
  }
  return { first, goneAt };
}
