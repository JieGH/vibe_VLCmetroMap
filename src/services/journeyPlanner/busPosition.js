// Where the bus of one chosen departure is, for the Journey marker (#192). Pure: no clock, no network, no DOM.
// A ladder, not an average: use the best source there is and say which one it is.
//   GPS (needs a live row up to 90 s old) > Arrival (same row) > Last arrival (row up to 10 min old) > Timetable > None
// Spec: docs/design/live-bus-on-journey.md. The live arrival names the bus (the feeds name no vehicle), GPS places it.
//
// estimateBus({ route, departure, rows, fixes, nowMs, prev }):
//   route      from loadBusRoute: { anchors: [[alongM, minutes]], stops: [{ along }], boardAlong }
//   departure  { id, scheduledMs }   Scheduled Departure at the boarding stop
//   rows       [{ seenMs, targetMs }] live rows of THIS departure, oldest first (absolute Target Arrival Timestamp)
//   fixes      [{ along, fixTimeMs }] GPS of this line and direction, along the route (fixesOnRoute), device clock
//   prev       the last result for this departure: the hold and the held bus survive any result, even a `none`
const GPS_MOVE_MS = 60000; // a fix is moved on for this long, and no longer
const GPS_DROP_MS = 90000; // the feed lags about 30 s and is read every 30 s: 60 s would flicker between GPS and Arrival
const GPS_KEEP_MS = 120000; // the held bus is remembered this long after its last fix
const DISAGREE_M = 800; // GPS and arrival further apart than this: trust neither, use the arrival
const ROW_FRESH_MS = 90000;
const LAST_ARRIVAL_MS = 600000;
const ENDED_MS = 20000; // a row this long past due is over
const BACK_M = 250; // a GPS pick this far behind the dot is another bus or a jump back
const REACH_FREE_MS = 30000; // with more countdown left a moved-on dot stays short of the stop
const STOP_REACH_M = 15;
const NO_DOT_MIN = 15;
const DISC_MIN = 5; // an arrival closer than this is one dot, further it is a stretch
const GPS_ERR_M = 130;
const TIMETABLE_ERR_M = 1100;
const MIN_SPEED = 3.3; // m/s; measured 2026-12-01 (docs/research/bus-calibration): buses drive slower than the timetable
const AVG_SHARE = 0.75; // of the route's average timetable speed: fast suburban lines (23, 25) need their own speed
const ARRIVAL_ERR_M = [[2, 186], [5, 249], [10, 366], [15, 504]]; // 80% error by minutes away, evening recording of 2026-12-01

const arrivalErrM = (min) => (ARRIVAL_ERR_M.find(([m]) => min <= m) ?? ARRIVAL_ERR_M.at(-1))[1];

const interpolate = (x, xs, ys) => {
  if (x <= xs[0]) return ys[0];
  if (x >= xs.at(-1)) return ys.at(-1);
  let i = 1;
  while (xs[i] < x) i += 1;
  return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1)) * (ys[i] - ys[i - 1]);
};
const minutesAt = (route, along) => interpolate(along, route.anchors.map((a) => a[0]), route.anchors.map((a) => a[1]));
const alongAt = (route, min) => interpolate(min, route.anchors.map((a) => a[1]), route.anchors.map((a) => a[0]));

// Timetable pace in m/s where the bus is; a stop that shares a minute with the next would give a crawl, so 2 m/s at least.
const paceAt = (route, along) => {
  const a = route.anchors;
  let i = 1;
  while (i < a.length - 1 && a[i][0] < along) i += 1;
  return Math.max(2, (a[i][0] - a[i - 1][0]) / (Math.max(0.5, a[i][1] - a[i - 1][1]) * 60));
};

// Timetable pace in m/s over the whole route.
const averagePace = ({ anchors }) => {
  const [m0, min0] = anchors[0];
  const [m1, min1] = anchors.at(-1);
  return min1 > min0 ? (m1 - m0) / (60 * (min1 - min0)) : 0;
};

const stopsBetween = (route, along) => route.stops.filter((s) => s.along > along + 1 && s.along <= route.boardAlong + 1).length;

export const estimateBus = ({ route, departure, rows = [], fixes = [], nowMs, prev = null }) => {
  const board = route.boardAlong;
  const memory = prev?.depId === departure.id ? prev : null;
  const furthest = memory?.maxAlong ?? null;
  const ownGps = memory && memory.gpsRef != null && nowMs - memory.gpsAtMs <= GPS_KEEP_MS ? memory : null;

  // Every result goes through here: never past the stop, the dot never backwards. The stretch is whole: its tail is kept from going back by the motion.
  const result = (r = {}) => {
    const along = r.along == null ? null : Math.max(Math.min(r.along, board), Math.min(furthest ?? 0, board));
    const stretch = r.stretch && along != null ? [Math.max(0, r.stretch[0]), Math.min(board, r.stretch[1])] : null;
    const source = along == null ? 'none' : r.source;
    return {
      depId: departure.id, source, kind: along == null ? 'none' : r.kind, along, stretch,
      uncertaintyM: along == null ? null : r.uncertaintyM,
      minutes: r.minutes ?? null,
      stopsAway: along == null ? null : stopsBetween(route, along),
      rowAgeMs: r.rowAgeMs ?? null,
      fixAgeMs: r.fixAgeMs ?? null,
      held: along != null && r.along != null && along > r.along + 0.5,
      ended: r.ended ?? false,
      gpsRef: r.gpsRef ?? ownGps?.gpsRef ?? null,
      gpsAtMs: r.gpsRef != null ? nowMs : ownGps?.gpsAtMs ?? null,
      maxAlong: along == null ? furthest : Math.max(along, furthest ?? 0),
    };
  };

  const row = rows.at(-1) ?? null;
  if (row && nowMs > row.targetMs + ENDED_MS) return result({ ended: true, minutes: 0 });

  const rowAgeMs = row ? nowMs - row.seenMs : null;
  const live = row && rowAgeMs <= LAST_ARRIVAL_MS;
  const arrivalMin = live ? (row.targetMs - nowMs) / 60000 : null;
  const timetableMin = departure.scheduledMs != null ? (departure.scheduledMs - nowMs) / 60000 : null;
  const countdownMin = arrivalMin ?? timetableMin; // minutes to the boarding stop
  if (countdownMin == null) return result();
  if (arrivalMin == null && nowMs > departure.scheduledMs + ENDED_MS) return result({ ended: true, minutes: 0 }); // a timetable departure is over too

  const atBoard = minutesAt(route, board);
  const firstMin = route.anchors[0][1];
  const left = Math.max(0, countdownMin);
  // It has not left its first stop: no dot, and no new GPS bus. A GPS bus already shown for this departure stays: a countdown that goes
  // back over the limit (the feed said 11 min again) must not make the dot flicker (F4).
  const early = atBoard - left < firstMin - 0.01;
  if (early && !ownGps) return result({ minutes: countdownMin });
  const search = alongAt(route, atBoard - left); // "Find": where the timetable walk puts it, for the GPS pick only

  // A fix moved on at timetable pace, but no faster than the countdown allows: the metres left from the fix over the
  // seconds from the fix to the Target Arrival Timestamp. No time left: timetable pace.
  const movedOn = (fix, ageMs) => {
    const secsLeft = (row.targetMs - fix.fixTimeMs) / 1000;
    const pace = paceAt(route, fix.along);
    const speed = secsLeft > 0 ? Math.min(pace, Math.max(0, board - fix.along) / secsLeft) : pace;
    const along = fix.along + (speed * Math.min(ageMs, GPS_MOVE_MS)) / 1000;
    const farFromStop = row.targetMs - nowMs > REACH_FREE_MS && fix.along < board - STOP_REACH_M;
    return farFromStop ? Math.min(along, board - STOP_REACH_M) : along;
  };

  if (live && rowAgeMs <= ROW_FRESH_MS) { // GPS places the bus, a row at most 90 s old names it: no fresh row, no GPS
    const near = fixes
      .map((fix) => { const ageMs = Math.max(0, nowMs - fix.fixTimeMs); return { fix, ageMs, along: movedOn(fix, ageMs) }; })
      .filter((c) => c.ageMs <= GPS_DROP_MS && Math.abs(c.along - search) <= DISAGREE_M && c.fix.along <= board + 30);
    let pick = null;
    if (ownGps) { // keep the bus it was following while it fits
      const reach = 400 + paceAt(route, ownGps.gpsRef) * 60;
      pick = near.filter((c) => Math.abs(c.fix.along - ownGps.gpsRef) < reach)
        .sort((a, b) => Math.abs(a.along - ownGps.gpsRef) - Math.abs(b.along - ownGps.gpsRef))[0] ?? null;
    }
    if (!pick && !early && near.length === 1) [pick] = near;
    if (pick && furthest != null && pick.along < furthest - BACK_M) pick = null; // the dot holds, the source drops to Arrival
    if (pick) {
      return result({ source: 'gps', kind: 'disc', along: pick.along, uncertaintyM: GPS_ERR_M, minutes: countdownMin, fixAgeMs: pick.ageMs, gpsRef: pick.fix.along });
    }
  }

  if (early) return result({ minutes: countdownMin });

  const arrival = (source) => {
    if (left > NO_DOT_MIN) return result({ minutes: countdownMin, rowAgeMs });
    const uncertaintyM = arrivalErrM(left);
    const place = Math.max(0, board - left * 60 * Math.max(MIN_SPEED, AVG_SHARE * averagePace(route))); // clamped here: result() would call a bus pushed on to the start held
    const kind = source === 'last' ? 'last' : left <= DISC_MIN ? 'dashed' : 'stretch';
    return result({ source, kind, along: place, uncertaintyM, minutes: countdownMin, rowAgeMs, stretch: [place - uncertaintyM, place + uncertaintyM] });
  };
  if (live && rowAgeMs <= ROW_FRESH_MS) return arrival('arrival');
  if (live) return arrival('last');

  if (timetableMin != null) {
    const wait = Math.max(0, timetableMin);
    if (atBoard - wait < firstMin || wait > NO_DOT_MIN) return result({ minutes: timetableMin });
    return result({ source: 'timetable', kind: 'hollow', along: alongAt(route, atBoard - wait), uncertaintyM: TIMETABLE_ERR_M, minutes: timetableMin });
  }
  return result({ minutes: countdownMin });
};
