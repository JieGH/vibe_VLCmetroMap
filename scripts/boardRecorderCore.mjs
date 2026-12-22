// Pure logic of the board recorder (#286, ADR-0025 decision 8): turns Adif boards and Renfe trip_updates feeds into append-only rows.
// No network, no disk. A train that is absent from a board is only called `vanished` when a board with trains proves the list was received.
const MIN = 60000;
const VANISH_LEAD_MIN = 2; // absent more than this long before its departure = vanished, else departed
export const GAP_MS = 2 * MIN; // a station silent for longer is an unanswered period

const VOLATILE = new Set(['countdown']); // minutes to departure: changes on nearly every board (seen 2026-12-22), so it is not a change of the train
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const numbersOf = (t) => (t.commercial_id ?? []).flatMap((c) => c.numbers ?? []).map(String);
export const trainKey = (t) => `${(numbersOf(t).join('/') || t.technical_number_planif) ?? ''}|${t.departure_time}`;

export function createBoardTracker() {
  const stations = new Map(); // station -> Map(key -> { first, last, raw })
  return {
    /** Rows for one board received at `now`. A board without trains counts as no list received: nothing is called gone. */
    onBoard(st, board, now) {
      const trains = board?.trains ?? [];
      if (!trains.length) return [{ k: 'empty', t: now, st }];
      if (!stations.has(st)) stations.set(st, new Map());
      const known = stations.get(st);
      const rows = [{ k: 'board', t: now, st, n: trains.length }];
      const present = new Set();
      for (const t of trains) {
        const key = trainKey(t);
        present.add(key);
        const was = known.get(key);
        if (!was) {
          const { status, observation, platform, delay_in, delay_out, company } = t;
          rows.push({ k: 'seen', t: now, st, key, numbers: numbersOf(t), tech: t.technical_number_planif ?? null, dep: t.departure_time, company, status, observation, platform, delay_in, delay_out });
          known.set(key, { first: now, last: now, raw: t });
          continue;
        }
        const changed = {};
        for (const f of new Set([...Object.keys(was.raw), ...Object.keys(t)])) if (!VOLATILE.has(f) && !same(was.raw[f], t[f])) changed[f] = [was.raw[f] ?? null, t[f] ?? null];
        if (Object.keys(changed).length) rows.push({ k: 'change', t: now, st, key, changed, raw: t }); // raw kept so our parsing never loses a fact
        was.last = now;
        was.raw = t;
      }
      for (const [key, was] of known) {
        if (present.has(key)) continue;
        known.delete(key);
        const depMs = Date.parse(was.raw.departure_time) + (was.raw.delay_out || 0) * MIN;
        const leadMin = Math.round((depMs - now) / MIN);
        rows.push({ k: 'gone', t: now, st, key, first: was.first, last: was.last, leadMin, reason: leadMin > VANISH_LEAD_MIN ? 'vanished' : 'departed', status: was.raw.status, raw: was.raw });
      }
      return rows;
    },
  };
}

/** A cancelled trip, or one with a skipped stop: the entities worth keeping whole. */
export const interesting = (e) => {
  const tu = e?.tripUpdate;
  if (tu?.trip?.scheduleRelationship === 'CANCELED') return 'CANCELED';
  const stu = (tu?.stopTimeUpdate ?? []).find((s) => s.scheduleRelationship && s.scheduleRelationship !== 'SCHEDULED');
  return stu ? `STOP_${stu.scheduleRelationship}` : null;
};

export function createFeedTracker() {
  const open = new Map(); // `${feed}|${id}` -> { first, last, raw }
  return {
    /** Rows for one answered feed. A null or empty answer is no list: nothing is ended. */
    onFeed(feed, json, now, bytes) {
      const ents = json?.entity;
      if (!Array.isArray(ents) || !ents.length) return [{ k: 'feed', t: now, feed, ok: false, bytes }];
      const rows = [{ k: 'feed', t: now, feed, ok: true, entities: ents.length, bytes }];
      const seen = new Set();
      for (const e of ents) {
        const kind = interesting(e);
        if (!kind) continue;
        const id = `${feed}|${e.id}`;
        seen.add(id);
        const was = open.get(id);
        if (!was) {
          rows.push({ k: 'cancel', t: now, feed, id: e.id, tripId: e.tripUpdate?.trip?.tripId, kind, raw: e });
          open.set(id, { first: now, last: now, raw: e });
        } else {
          if (!same(was.raw, e)) rows.push({ k: 'cancel_change', t: now, feed, id: e.id, kind, raw: e });
          was.last = now;
          was.raw = e;
        }
      }
      for (const [id, was] of open) {
        if (!id.startsWith(`${feed}|`) || seen.has(id)) continue;
        open.delete(id);
        rows.push({ k: 'cancel_end', t: now, feed, id: id.slice(feed.length + 1), first: was.first, last: was.last });
      }
      return rows;
    },
    /** At a clean stop: what is still open ends here. */
    close(now) {
      const rows = [...open].map(([id, was]) => { const feed = id.split('|')[0]; return { k: 'cancel_end', t: now, feed, id: id.slice(feed.length + 1), first: was.first, last: was.last, open: true }; });
      open.clear();
      return rows;
    },
  };
}

/** The unanswered period of a station before a board at `now`, or null. */
export const gapBefore = (lastAt, now) => (now - lastAt > GAP_MS ? { from: lastAt, to: now, ms: now - lastAt } : null);

const count = (m, v) => m.set(v, (m.get(v) ?? 0) + 1);
const tally = (m) => Object.fromEntries([...m].sort((a, b) => b[1] - a[1]));

/** The facts #286 asks for, from the rows of one or more recordings. */
export function summarize(rows) {
  const out = { runs: 0, boards: {}, empty: {}, trains: {}, gaps: {}, vanished: [], cancelled: [], status: new Map(), observation: new Map(), changedFields: new Map(), feeds: {} };
  const adifNumbers = new Set();
  const cancels = new Map();
  const conns = new Map(); // conn -> { open, lastT, wire, text }
  const seenKeys = new Set();
  const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  for (const r of rows) {
    if (r.k === 'start') out.runs++;
    else if (r.k === 'board') {
      inc(out.boards, r.st);
      const c = conns.get(r.conn) ?? { open: r.connAt ?? r.t, wire: 0, text: 0 };
      c.lastT = r.t; c.wire = Math.max(c.wire, r.wire ?? 0); c.text = Math.max(c.text, r.text ?? 0);
      conns.set(r.conn, c);
    } else if (r.k === 'empty') inc(out.empty, r.st);
    else if (r.k === 'gap') out.gaps[r.st] = (out.gaps[r.st] ?? 0) + r.ms;
    else if (r.k === 'seen') {
      for (const n of [...r.numbers, r.tech]) if (n) adifNumbers.add(String(n));
      if (!seenKeys.has(`${r.st}|${r.key}`)) { seenKeys.add(`${r.st}|${r.key}`); inc(out.trains, r.st); }
      count(out.status, r.status ?? '(none)');
      if (r.observation) count(out.observation, r.observation);
    } else if (r.k === 'change') {
      for (const [f, [, v]] of Object.entries(r.changed)) { count(out.changedFields, f); if (f === 'status') count(out.status, v); if (f === 'observation' && v) count(out.observation, v); }
    } else if (r.k === 'gone' && r.reason === 'vanished') out.vanished.push({ st: r.st, key: r.key, leadMin: r.leadMin, last: r.last, status: r.status });
    else if (r.k === 'cancel') cancels.set(`${r.feed}|${r.id}`, { feed: r.feed, id: r.id, tripId: r.tripId, kind: r.kind, first: r.t, last: r.t });
    else if (r.k === 'cancel_end') { const c = cancels.get(`${r.feed}|${r.id}`); if (c) { c.first = Math.min(c.first, r.first); c.last = Math.max(c.last, r.last); } }
    else if (r.k === 'feed') { const f = (out.feeds[r.feed] ??= { polls: 0, failed: 0, bytes: 0 }); f.polls++; if (!r.ok) f.failed++; f.bytes += r.bytes ?? 0; }
  }
  for (const c of cancels.values()) {
    const digits = (c.tripId ?? '').match(/\d+/g) ?? [];
    const cands = c.feed.endsWith('LD') ? [String(c.tripId ?? '').slice(0, 5)] : digits.flatMap((d) => [d, d.slice(0, 5), d.slice(-5)]);
    out.cancelled.push({ ...c, onAdif: cands.some((n) => adifNumbers.has(n)) });
  }
  const mins = [...conns.values()].reduce((s, c) => s + Math.max(0, c.lastT - c.open) / MIN, 0);
  const wire = [...conns.values()].reduce((s, c) => s + c.wire, 0);
  const text = [...conns.values()].reduce((s, c) => s + c.text, 0);
  out.bytes = { wire, text, minutes: Math.round(mins), wirePerMin: mins ? Math.round(wire / mins) : null, textPerMin: mins ? Math.round(text / mins) : null };
  return { ...out, status: tally(out.status), observation: tally(out.observation), changedFields: tally(out.changedFields) };
}
