// Aena answers from several cache servers and some lag minutes behind the others, also on a unique address, and `Last-Modified` is only the
// moment of the answer, so it cannot order them (ADR-0027 decision 12, measured 2026-12-23). The guard works on one flight and one field at a
// time: a value that is new is shown at once, a value seen before (or one that looks like a step back) must be read without a break for HOLD_MS
// before it replaces the shown one, because a real return keeps coming while a lagging server only shows it now and then.
// Pure: `settle(previous good read, new read)` gives the read to keep. Its history is small and lives in the good read itself.
import { flightKey } from '../../src/utils/flightBoard.js';

export const HOLD_MS = 5 * 60_000;
const KEEP_MS = 30 * 60_000; // how long the history of a flight that left stays
const GAP_MS = 90_000; // more than this between two kept reads: nobody watched in between, so only this much counts towards a hold
const SEEN_MAX = 6; // other values remembered per field

// A field is its flight's property, or two that move together.
const FIELDS = { status: ['status'], expected: ['expected', 'delay'], gate: ['gate'], belt: ['belt'], desks: ['desks'], hall: ['hall'], terminal: ['terminal'] };
const PLACES = ['gate', 'belt', 'desks', 'hall', 'terminal'];
// Progress of a status: a higher one is never held (a cancellation and a diversion are the highest, and either shows at once when new), a lower one is read as a step back.
const PROGRESS = {
  scheduled: 0, ontime: 1, delayed: 1, newgate: 1, boarding: 2, lastcall: 3, closed: 4, ready: 4,
  air: 5, approaching: 6, landed: 7, bags: 8, departed: 9, finished: 9, cancelled: 10, diverted: 10,
};
const progress = (s) => PROGRESS[s] ?? 1;

// `field` of flight `was` (shown) is to become `v`. True when it may be shown now.
function wins(field, was, v, e, at) {
  const cur = was[field];
  if (field === 'status' && progress(v) > progress(cur)) return true;
  const stepBack = (field === 'status' && progress(v) < progress(cur)) || (PLACES.includes(field) && v == null && cur != null);
  if (!stepBack && !e.o.includes(v)) return true; // never seen: a real change as far as anyone can tell
  return at - e.s >= HOLD_MS;
}

/** prev: the last kept read {at, flights, history} or null; next: the new read {at, flights}. Gives the read to keep. */
export function settle(prev, next) {
  // After a pause longer than the hold nobody has seen the old state for long, and it would hold the new one back: start again.
  if (!prev?.history || next.at - prev.at > HOLD_MS) return { ...next, history: {} };
  const at = next.at;
  const unwatched = Math.max(0, at - prev.at - GAP_MS); // added to every waiting mark. Starting the wait again instead would let a wrong state stay for ever when someone looks only every few minutes.
  const was = new Map(prev.flights.map((f) => [flightKey(f), f]));
  const flights = [];
  const history = {};
  const keep = (key, h) => { if (Object.keys(h).length) history[key] = h; };
  const here = new Set();

  for (const read of next.flights) {
    const key = flightKey(read);
    here.add(key);
    const { missing: _missing, ...h } = prev.history[key] ?? {}; // it is in this answer
    if (h.back) h.back += unwatched;
    const shown = was.get(key);
    if (!shown) {
      // Never known, or dropped: a dropped flight that a lagging answer still has must be read without a break first.
      if (h.gone) {
        h.back ??= at;
        if (at - h.back < HOLD_MS) { keep(key, h); continue; }
      }
      flights.push(read);
      continue;
    }
    const out = { ...read };
    for (const [field, names] of Object.entries(FIELDS)) {
      const v = read[field];
      const e = { o: [], ...h[field] };
      if (e.s) e.s += unwatched;
      if (v === shown[field]) delete e.s;
      else {
        e.s ??= at;
        if (wins(field, shown, v, e, at)) {
          e.o = [...e.o.filter((x) => x !== v), shown[field]].slice(-SEEN_MAX);
          delete e.s;
        } else {
          for (const n of names) out[n] = shown[n];
          if (!e.o.includes(v)) e.o = [...e.o, v].slice(-SEEN_MAX);
        }
      }
      if (e.o.length || e.s) h[field] = e; else delete h[field];
    }
    flights.push(out);
    keep(key, h);
  }

  for (const [key, f] of was) {
    if (here.has(key)) continue;
    const h = { ...prev.history[key] };
    if (h.missing) h.missing += unwatched;
    h.missing ??= at;
    if (at - h.missing < HOLD_MS) { flights.push(f); keep(key, h); } else history[key] = { gone: at }; // missing from every answer for 5 minutes
  }
  for (const [key, h] of Object.entries(prev.history)) {
    if (!here.has(key) && !was.has(key) && h.gone && at - h.gone < KEEP_MS) history[key] = { gone: h.gone };
  }
  return { ...next, flights: flights.sort((a, b) => a.scheduled - b.scheduled), history };
}
