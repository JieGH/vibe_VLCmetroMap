// Pure logic of the board recorder (#286, ADR-0025 decision 8): turns Adif boards and Renfe trip_updates feeds into append-only rows.
// No network, no disk. A train that is absent from a board is only called `vanished` when a board with trains proves the list was received.
const MIN = 60000;
const VANISH_LEAD_MIN = 2; // absent more than this long before its departure = vanished, else departed
export const GAP_MS = 2 * MIN; // a station silent for longer is an unanswered period
export const WATCHDOG_MS = 5 * MIN; // no board at all for this long: reconnect (also the wait after a first error before calling it a refusal)
export const watchdogDue = (lastBoardAt, lastResetAt, now) => now - Math.max(lastBoardAt, lastResetAt) >= WATCHDOG_MS;
export const refusalDue = (firstErrorAt, now) => firstErrorAt != null && now - firstErrorAt >= WATCHDOG_MS;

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
      const atStart = !stations.has(st); // first board of this run: first-seen is only the start of the run
      if (atStart) stations.set(st, new Map());
      const known = stations.get(st);
      const rows = [{ k: 'board', t: now, st, n: trains.length }];
      const present = new Set();
      for (const t of trains) {
        let key = trainKey(t);
        for (let n = 2; present.has(key); n++) key = `${trainKey(t)}#${n}`; // same number and time twice: the later one keeps its own key, in list order
        present.add(key);
        const was = known.get(key);
        if (!was) {
          const { status, observation, platform, delay_in, delay_out, company } = t;
          rows.push({ k: 'seen', t: now, st, key, numbers: numbersOf(t), tech: t.technical_number_planif ?? null, dep: t.departure_time, company, status, observation, platform, delay_in, delay_out, ...(atStart && { atStart }) });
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
        const reason = now - was.last > GAP_MS ? 'unknown' : leadMin > VANISH_LEAD_MIN ? 'vanished' : 'departed'; // after a gap we cannot tell why it left
        rows.push({ k: 'gone', t: now, st, key, first: was.first, last: was.last, leadMin, reason, status: was.raw.status, raw: was.raw });
      }
      return rows;
    },
  };
}

/** A cancelled trip, or one with a skipped stop: the entities worth keeping whole (NO_DATA is not one of them). */
export const interesting = (e) => {
  const tu = e?.tripUpdate;
  if (tu?.trip?.scheduleRelationship === 'CANCELED') return 'CANCELED';
  return (tu?.stopTimeUpdate ?? []).some((s) => s.scheduleRelationship === 'SKIPPED') ? 'STOP_SKIPPED' : null;
};
// The relationship facts of an entity: a delay that moves is not one of them.
const facts = (e) => [e.tripUpdate?.trip?.scheduleRelationship, (e.tripUpdate?.stopTimeUpdate ?? []).filter((s) => s.scheduleRelationship && s.scheduleRelationship !== 'SCHEDULED').map((s) => [s.stopId ?? s.stopSequence, s.scheduleRelationship])];
// Train number inside a trip id: long distance = first five digits; Cercanías ids look like 2056X22358C3 (format seen, not documented).
export const tripNumber = (feed, tripId = '') => (feed.endsWith('LD') ? tripId.slice(0, 5) : tripId.match(/X(\d+)/)?.[1] ?? tripId);

export function createFeedTracker() {
  const open = new Map(); // `${feed}|${id}` -> { first, last, raw, facts, parts }
  const started = new Set();
  return {
    /** Rows for one answered feed. A null or empty answer is no list: nothing is ended. */
    onFeed(feed, json, now, bytes) {
      const ents = json?.entity;
      if (!Array.isArray(ents) || !ents.length) return [{ k: 'feed', t: now, feed, ok: false, bytes }];
      const atStart = !started.has(feed);
      started.add(feed);
      const rows = [{ k: 'feed', t: now, feed, ok: true, entities: ents.length, bytes }];
      const seen = new Set();
      const byNumber = new Map();
      for (const e of ents) { const trip = e.tripUpdate?.trip; const n = tripNumber(feed, trip?.tripId); byNumber.set(n, [...(byNumber.get(n) ?? []), { id: e.id, tripId: trip?.tripId, rel: trip?.scheduleRelationship }]); }
      for (const e of ents) {
        const kind = interesting(e);
        if (!kind) continue;
        const id = `${feed}|${e.id}`;
        seen.add(id);
        const f = JSON.stringify(facts(e));
        // can one part of a train be cancelled while the rest runs? the other entities of the same number, trip id and relationship
        const parts = kind === 'CANCELED' ? (byNumber.get(tripNumber(feed, e.tripUpdate.trip.tripId)) ?? []).filter((p) => p.id !== e.id).map(({ tripId, rel }) => ({ tripId, rel })).sort((a, b) => String(a.tripId).localeCompare(String(b.tripId))) : null;
        const was = open.get(id);
        if (!was) {
          rows.push({ k: 'cancel', t: now, feed, id: e.id, tripId: e.tripUpdate?.trip?.tripId, kind, ...(atStart && { atStart }), parts, raw: e });
          open.set(id, { first: now, last: now, raw: e, facts: f, parts: JSON.stringify(parts) });
        } else {
          if (was.facts !== f) rows.push({ k: 'cancel_change', t: now, feed, id: e.id, kind, raw: e });
          if (was.parts !== JSON.stringify(parts)) rows.push({ k: 'cancel_parts', t: now, feed, id: e.id, parts });
          Object.assign(was, { last: now, raw: e, facts: f, parts: JSON.stringify(parts) });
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
const perCompany = (m) => Object.fromEntries([...m].map(([c, v]) => [c, tally(v)]));
const bump = (m, company, value) => { if (!m.has(company)) m.set(company, new Map()); count(m.get(company), value); };

/** The facts #286 asks for, from the rows of one or more recordings. */
export function summarize(rows) {
  const out = { runs: 0, boards: {}, empty: {}, trains: {}, atStart: {}, gaps: {}, vanished: [], cameBack: 0, unknownGone: 0, cancelled: [], status: new Map(), observation: new Map(), changedFields: new Map(), feeds: {} };
  const byNumber = new Map(); // train number -> Adif departures { st, dep, seenT, left }
  const last = new Map(); // st|key -> latest Adif departure entry
  const vanished = new Map(); // st|key -> vanished row, until it comes back
  const cancels = new Map();
  const conns = new Map(); // run:conn -> { open, lastT, wire, text }: connection numbers restart at 1 in every run
  const seenKeys = new Set();
  const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  const lastEp = (c) => c.episodes.at(-1);
  const endOpen = () => cancels.forEach((c) => { const e = lastEp(c); if (e && e.end === undefined) e.end = 'unknown'; }); // no cancel_end row: a crash
  for (const r of rows) {
    if (r.k === 'start') { endOpen(); out.runs++; }
    else if (r.k === 'board') {
      inc(out.boards, r.st);
      const id = `${out.runs}:${r.conn}`;
      const c = conns.get(id) ?? { open: r.connAt ?? r.t, wire: 0, text: 0 };
      c.lastT = r.t; c.wire = Math.max(c.wire, r.wire ?? 0); c.text = Math.max(c.text, r.text ?? 0);
      conns.set(id, c);
    } else if (r.k === 'empty') inc(out.empty, r.st);
    else if (r.k === 'gap') out.gaps[r.st] = (out.gaps[r.st] ?? 0) + r.ms;
    else if (r.k === 'seen') {
      const entry = { st: r.st, dep: r.dep, seenT: r.t, left: null };
      for (const n of new Set([...r.numbers, r.tech].filter(Boolean).map(String))) byNumber.set(n, [...(byNumber.get(n) ?? []), entry]);
      last.set(`${r.st}|${r.key}`, entry);
      if (vanished.delete(`${r.st}|${r.key}`)) out.cameBack++;
      if (r.atStart) inc(out.atStart, r.st);
      if (!seenKeys.has(`${r.st}|${r.key}`)) { seenKeys.add(`${r.st}|${r.key}`); inc(out.trains, r.st); }
      bump(out.status, r.company ?? '(none)', r.status ?? '(none)');
      if (r.observation) bump(out.observation, r.company ?? '(none)', r.observation);
    } else if (r.k === 'change') {
      for (const [f, [, v]] of Object.entries(r.changed)) { count(out.changedFields, f); if (f === 'status') bump(out.status, r.raw?.company ?? '(none)', v); if (f === 'observation' && v) bump(out.observation, r.raw?.company ?? '(none)', v); }
    } else if (r.k === 'gone') {
      const e = last.get(`${r.st}|${r.key}`);
      if (e) e.left = { t: r.t, reason: r.reason };
      if (r.reason === 'vanished') vanished.set(`${r.st}|${r.key}`, { st: r.st, key: r.key, leadMin: r.leadMin, last: r.last, status: r.status });
      else if (r.reason === 'unknown') out.unknownGone++;
    } else if (r.k === 'cancel') {
      const id = `${r.feed}|${r.id}`;
      const c = cancels.get(id) ?? { feed: r.feed, id: r.id, tripId: r.tripId, kind: r.kind, episodes: [], parts: null };
      const e = lastEp(c);
      if (e && e.end === undefined) e.end = 'unknown'; // set again with no cancel_end in between
      c.episodes.push({ first: r.t, last: undefined, end: undefined, atStart: !!r.atStart });
      c.parts = r.parts ?? null;
      cancels.set(id, c);
    } else if (r.k === 'cancel_parts') { const c = cancels.get(`${r.feed}|${r.id}`); if (c) { c.parts = r.parts; c.partsChanged = (c.partsChanged ?? 0) + 1; } }
    else if (r.k === 'cancel_end') {
      const e = lastEp(cancels.get(`${r.feed}|${r.id}`) ?? { episodes: [] });
      if (e && e.end === undefined) { e.first = Math.min(e.first, r.first); e.last = r.last; e.end = r.open ? 'stop' : 'cleared'; e.endT = r.t; }
    }
    else if (r.k === 'feed') { const f = (out.feeds[r.feed] ??= { polls: 0, failed: 0, bytes: 0 }); f.polls++; if (!r.ok) f.failed++; f.bytes += r.bytes ?? 0; }
  }
  endOpen();
  out.vanished = [...vanished.values()];
  for (const c of cancels.values()) {
    const digits = (c.tripId ?? '').match(/\d+/g) ?? [];
    const cands = c.feed.endsWith('LD') ? [tripNumber('LD', c.tripId)] : [tripNumber('CI', c.tripId), ...digits.flatMap((d) => [d, d.slice(0, 5), d.slice(-5)])];
    const adif = [...new Set(cands.flatMap((n) => byNumber.get(n) ?? []))];
    out.cancelled.push({ ...c, first: Math.min(...c.episodes.map((e) => e.first)), adif, onAdif: adif.length > 0 });
  }
  const mins = [...conns.values()].reduce((s, c) => s + Math.max(0, c.lastT - c.open) / MIN, 0);
  const wire = [...conns.values()].reduce((s, c) => s + c.wire, 0);
  const text = [...conns.values()].reduce((s, c) => s + c.text, 0);
  out.bytes = { wire, text, minutes: Math.round(mins), wirePerMin: mins ? Math.round(wire / mins) : null, textPerMin: mins ? Math.round(text / mins) : null };
  return { ...out, status: perCompany(out.status), observation: perCompany(out.observation), changedFields: tally(out.changedFields) };
}
