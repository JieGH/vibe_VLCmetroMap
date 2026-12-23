// Pure core of the flight recorder (#308): Aena board diffs and ADS-B landing/takeoff detection. No network, no disk.
export const VLC = { lat: 39.4893, lon: -0.4816 };
const NEAR_KM = 6; // a report this close to the field counts as "at the airport"
const AIR_KM = 15; // the first or last airborne report of a takeoff or landing may be a bit further out
const PAIR_MS = 120000; // two reports of one aircraft further apart than this are not consecutive
const PT_EVERY_MS = 60000;
const PT_MOVED_KM = 0.1; // parked transmitters stay on for days: without this their snapshots grow without end
const SIGHTING_MAX_MS = 6 * 3600000; // the same for airport vehicles that keep driving
const SIGHTING_GAP_MS = 5 * 60000;
const FORGET_MS = 10 * 60000;
const REPEAT_MS = 2000; // the same report comes back with a time that jitters by a second or so
const COLLAPSE_MIN_ROWS = 20; // a smaller board may really shrink to a few rows
const COLLAPSE_RATIO = 0.3;
const COLLAPSE_ACCEPT_AFTER = 3; // consecutive collapsed answers

const km = (a, b) => {
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ---------- Aena ----------
// Codeshares differ by company or number, the same number on two days by date; the 2nd+ row with an identical key gets #n, in answer order.
export const rowKeys = (type, rows) => {
  const seen = new Map();
  return rows.map((r) => {
    const base = [type, r.fecha, r.iataCompania ?? r.codigosCompania, r.numVuelo, r.horaProgramada, r.iataOtro].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base}#${n}` : base;
  });
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const changed = (old, row) => {
  const ch = {};
  for (const f of new Set([...Object.keys(old), ...Object.keys(row)])) if (!same(old[f], row[f])) ch[f] = [old[f] ?? null, row[f] ?? null];
  return ch;
};

/**
 * prev: Map key -> row (the last accepted answer of this board). Returns { odd } for an answer that must not be diffed
 * (not a list, empty or collapsed while rows were known: never "all rows gone"), else { events, next }.
 * A collapsed answer comes back with collapsed:true; the caller counts those in a row (not other failures) as collapseStreak,
 * and from COLLAPSE_ACCEPT_AFTER on it is accepted, so a real shrink cannot freeze the recorder.
 */
export function diffBoard(type, prev, answer, collapseStreak = 0) {
  if (!Array.isArray(answer)) return { odd: 'not a list' };
  const rows = answer.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
  if (!rows.length && prev.size) return { odd: 'empty answer' };
  if (collapseStreak < COLLAPSE_ACCEPT_AFTER && prev.size >= COLLAPSE_MIN_ROWS && rows.length < prev.size * COLLAPSE_RATIO) return { odd: `collapsed from ${prev.size} to ${rows.length} rows`, collapsed: true };
  const events = [];
  const next = new Map();
  rowKeys(type, rows).forEach((key, i) => {
    const row = rows[i];
    next.set(key, row);
    const old = prev.get(key);
    if (!old) events.push({ ev: 'new', type, key, row });
    else { const ch = changed(old, row); if (Object.keys(ch).length) events.push({ ev: 'chg', type, key, ch }); }
  });
  for (const key of prev.keys()) if (!next.has(key)) events.push({ ev: 'gone', type, key });
  return { events, next };
}

/** Rebuilds a board from saved rows of one type (restart). */
export function replay(rows) {
  const map = new Map();
  for (const e of rows) {
    if (e.ev === 'new') map.set(e.key, e.row);
    else if (e.ev === 'chg' && map.has(e.key)) { const row = { ...map.get(e.key) }; for (const [f, [, v]] of Object.entries(e.ch)) { if (v === null) delete row[f]; else row[f] = v; } map.set(e.key, row); }
    else if (e.ev === 'gone') map.delete(e.key);
  }
  return map;
}

/** True when Last-Modified `lm` is older than the last one seen: the answer came from a stale cache server. */
export const isOlder = (last, lm) => !!(last && lm && Date.parse(lm) < Date.parse(last));

// ---------- ADS-B ----------
const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** adsb.fi answer -> aircraft with a position; t is the time of the report, not of the request. */
export const readAircraft = (json, now) => (Array.isArray(json?.ac) ? json.ac : []).flatMap((a) => {
  if (!a?.hex || typeof a.lat !== 'number' || typeof a.lon !== 'number') return [];
  const ground = a.alt_baro === 'ground';
  return [{
    hex: String(a.hex).toLowerCase(), cs: clean(a.flight), reg: clean(a.r), type: clean(a.t), lat: a.lat, lon: a.lon,
    alt: ground ? 0 : typeof a.alt_baro === 'number' ? a.alt_baro : null, ground, gs: typeof a.gs === 'number' ? a.gs : null,
    t: now - (typeof a.seen_pos === 'number' ? a.seen_pos * 1000 : 0),
  }];
});

const isRepeat = (p, a) => p.lat === a.lat && p.lon === a.lon && p.ground === a.ground && Math.abs(a.t - p.t) <= REPEAT_MS;

/** Landings and takeoffs at VLC from consecutive reports of one hex. `last` is a Map hex -> previous report, updated in place. */
export function detect(last, aircraft) {
  const events = [];
  for (const a of aircraft) {
    const p = last.get(a.hex);
    if (p && isRepeat(p, a)) continue;
    if (p && a.t > p.t) {
      const d = km(VLC, a);
      const dp = km(VLC, p);
      let ev = null;
      if (a.t - p.t <= PAIR_MS) {
        if (!p.ground && a.ground && d <= NEAR_KM && dp <= AIR_KM) ev = 'land';
        else if (p.ground && !a.ground && dp <= NEAR_KM && d <= AIR_KM) ev = 'takeoff';
      }
      if (ev) events.push({ t: a.t, src: 'adsb', ev, hex: a.hex, cs: a.cs, reg: a.reg, type: a.type, lat: a.lat, lon: a.lon, alt: a.alt, gs: a.gs, prevT: p.t, prevAlt: p.alt });
    }
    if (!p || a.t > p.t) last.set(a.hex, a);
  }
  return events;
}
export const forget = (last, now) => { for (const [h, p] of last) if (now - p.t > FORGET_MS) last.delete(h); };

/** One sighting per hex+callsign: first, last, the last report and a position about once a minute while it moves. `open` is a Map, updated in place. */
export function track(open, aircraft) {
  for (const a of aircraft) {
    if (!a.cs) continue;
    const k = `${a.hex}|${a.cs}`;
    let s = open.get(k);
    if (!s) { s = { src: 'adsb', ev: 'sighting', id: `${k}|${a.t}`, hex: a.hex, cs: a.cs, reg: a.reg, type: a.type, first: a.t, last: a.t, n: 0, pts: [], lastPos: null, lastPt: null }; open.set(k, s); }
    const pos = [a.t, +a.lat.toFixed(4), +a.lon.toFixed(4), a.alt, a.gs];
    if (s.n && (a.t <= s.last || (pos[1] === s.lastPos[1] && pos[2] === s.lastPos[2] && a.t - s.last <= REPEAT_MS))) continue;
    s.last = a.t; s.n++; s.lastPos = pos;
    if (!s.lastPt || (a.t - s.lastPt.t >= PT_EVERY_MS && km(s.lastPt, a) >= PT_MOVED_KM)) { s.pts.push(pos.slice(0, 4)); s.lastPt = a; }
  }
}
const toRow = (s, t, extra) => { const { lastPt: _, ...row } = s; return { t, ...row, ...extra }; };
/** Copies of the open sightings with open:true. A later row with the same id (more n, a later lastPos) replaces it; the closing row has no open. */
export const openSightings = (open, now) => [...open.values()].map((s) => toRow(s, now, { open: true }));
/** Removes and returns finished sightings (no report for 5 min, older than 6 h, or all with force). */
export function closeSightings(open, now, force = false) {
  const out = [];
  for (const [k, s] of open) if (force || now - s.last > SIGHTING_GAP_MS || now - s.first > SIGHTING_MAX_MS) { out.push(toRow(s, now)); open.delete(k); }
  return out;
}

// ---------- read counters ----------
/** Reads per source since the last beat, so an outage can be told from a calm period. */
export const newReads = (names) => Object.fromEntries(names.map((n) => [n, { ok: 0, failed: 0, lastOk: null }]));
export function countRead(reads, src, ok, now) {
  if (ok) { reads[src].ok++; reads[src].lastOk = now; } else reads[src].failed++;
}
/** The counters to write in a beat row; ok and failed start again from 0, lastOk stays. */
export function takeReads(reads) {
  const out = JSON.parse(JSON.stringify(reads));
  for (const r of Object.values(reads)) { r.ok = 0; r.failed = 0; }
  return out;
}
