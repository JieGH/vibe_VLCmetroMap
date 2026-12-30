// Station Timetable logic (#165): pure functions over the generated GTFS data in
// src/data/station-timetables/ (format: scripts/build_station_timetables.cjs).
//
// Times are minutes since the start of a Service Day, so 24:xx is >= 1440. A train
// at 01:30 belongs to the previous calendar day's Service Day.

import { normalizeAccents } from '../utils/fuzzySearch';
import { sameTerminus } from './journeyPlanner/terminusName';
import { keyOf, dateOfKey, servicesOnDay } from '../utils/dayKey';
import { madridWall } from '../utils/madridTime';

export { keyOf, dateOfKey };

export const SERVICE_DAY_START_MIN = 4 * 60; // before this, "today" is still yesterday's Service Day
export const MAX_MINUTES = 28 * 60 - 1;      // latest time the stepper can reach
export const DAYS_SHOWN = 8;

const pad = (n) => String(n).padStart(2, '0');

/** The Service Day a moment belongs to (by the Madrid clock, not the phone's), and minutes elapsed since its midnight. */
export const serviceDayOf = (date) => {
  const wall = madridWall(date.getTime());
  const minutes = wall.getUTCHours() * 60 + wall.getUTCMinutes();
  const early = minutes < SERVICE_DAY_START_MIN;
  // A calendar date only: its local-midnight Date carries no zone meaning (dayKey.js).
  const day = new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() - (early ? 1 : 0));
  return { key: keyOf(day), minutes: early ? minutes + 1440 : minutes };
};


/** Today's Service Day plus the next seven, never past the feed's last day unless a weekdays fallback covers it (#245). */
export const listDays = (calendar, now) => {
  const base = dateOfKey(serviceDayOf(now).key);
  const days = [];
  for (let i = 0; i < DAYS_SHOWN; i += 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const key = keyOf(d);
    if (!calendar.weekdays && key > calendar.feedEnd) break;
    days.push({ key, date: d });
  }
  return days;
};

export const isExpired = (calendar, now) => !calendar.weekdays && serviceDayOf(now).key > calendar.feedEnd;

/**
 * The GTFS stop_id for a Station panel's properties. A stop_id is trusted only when
 * the feed names that stop the same as the Station; otherwise the feed is searched
 * by name. Never assumes the two id spaces in this repo agree.
 */
export const resolveStopId = (calendar, props) => {
  const id = props?.stop_id != null ? String(props.stop_id) : null;
  if (id && calendar.stops[id] === props.name) return id;
  const hit = Object.entries(calendar.stops).find(([, name]) => name === props?.name);
  return hit ? hit[0] : null;
};

/** Every Scheduled Departure at a stop on a Service Day, across lines, sorted by time. `arrivals`: the Scheduled Arrivals instead, of the trains that did not start there (Renfe, #464). */
export const departuresFor = (lines, calendar, stopId, dayKey, arrivals = false) => {
  const services = servicesOnDay(calendar, dayKey);
  const out = [];
  for (const { line, patterns, starts, numbers } of lines) {
    // Latest trip start of the line anywhere on this day, for lastDepartures.
    const lineLast = Math.max(...patterns.flatMap((_, idx) => services.map((sid) => (starts[sid]?.[idx] || []).reduce((a, b) => a + b, 0))));
    patterns.forEach((p, idx) => {
      const stops = p.s.split(' ');
      const at = stops.indexOf(String(stopId));
      if (at < 0 || at === (arrivals ? 0 : stops.length - 1)) return; // not served, or the train terminates (arrivals: starts) here
      const offset = Number(((arrivals && p.a) || p.o).split(' ')[at]);
      for (const sid of services) {
        let t = 0;
        (starts[sid]?.[idx] || []).forEach((delta, k) => {
          t += delta;
          // number, stops, at: only Renfe timetables carry `numbers` (#216); they let a live train find its row.
          out.push({ min: t + offset, line, headsign: p.h, start: t, lineLast, next: stops[at + 1], number: numbers?.[sid]?.[idx]?.[k], stops, at });
        });
      }
    });
  }
  return out.sort((a, b) => a.min - b.min);
};

export const formatMinutes = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

export const LINE_END_SLACK_MIN = 120;

/**
 * The last departure of each line and direction, sorted by time. `deps` must be in time order.
 * A line whose trips here stop long before the line itself stops (`lineLast`, e.g. L5's few
 * morning trips via Machado) is left out, unless every line would be.
 */
export const lastDepartures = (deps) => {
  const groups = new Map();
  deps.forEach((d) => {
    // Per line + direction (next stop), not per headsign: short-run headsigns (morning-only trips) would pull Last back to 05:00.
    const k = d.next === undefined ? d.line : `${d.line}|${d.next}`;
    groups.set(k, [...(groups.get(k) || []), d]);
  });
  const all = [...groups.values()];
  const ending = all.filter((g) => !(g.at(-1).start < g.at(-1).lineLast - LINE_END_SLACK_MIN));
  return (ending.length ? ending : all)
    .map((g) => g.at(-1))
    .sort((a, b) => a.min - b.min);
};

/** Row index a pick scrolls to (-1 = past the end, so the bottom). */
export const targetIndex = (rows, pick) => (pick.last ? rows.indexOf(lastDepartures(rows)[0]) : rows.findIndex((d) => d.min >= pick.min));

/** Where a chip puts the list: { dayIndex, min }. `deps` belong to the selected day. */
export const chipStart = (chip, { deps, dayIndex, now }) => {
  const nowMin = serviceDayOf(now).minutes;
  if (chip === 'first') return { dayIndex, min: deps[0]?.min ?? 0 };
  if (chip === 'last') {
    return { dayIndex, min: lastDepartures(deps)[0]?.min ?? 0, last: true };
  }
  return { dayIndex: 0, min: nowMin };
};

export const HOURS = [...Array(20).keys()].map((i) => i + 4).concat([0, 1, 2, 3]); // Service Day order
/** Hour on the clock -> minutes into the Service Day: 00-03 belong to the day before. */
export const hourToMin = (h) => (h < 4 ? h + 24 : h) * 60;

/** ±1h that rolls over days. `vis` = visible departures of the day; `nextVis` / `prevVis` = those of the neighbours (null = no such day). Returns a pick, or null when +1h is impossible. */
export const stepHour = (dir, pick, vis, nextVis, prevVis, now) => {
  const target = pick.min + dir * 60;
  if (dir > 0) {
    const last = vis.length ? vis[vis.length - 1].min : -1;
    if (target <= Math.min(last, MAX_MINUTES)) return { dayIndex: pick.dayIndex, min: target };
    return nextVis ? chipStart('first', { deps: nextVis, dayIndex: pick.dayIndex + 1, now }) : null;
  }
  if (pick.dayIndex > 0 && prevVis && target < (vis[0]?.min ?? 0)) {
    const { last, ...prev } = chipStart('last', { deps: prevVis, dayIndex: pick.dayIndex - 1, now }); // leaves Last mode
    return prev;
  }
  return { dayIndex: pick.dayIndex, min: Math.max(0, target) };
};

export const FILL_WINDOW_MIN = 120;
const FILL_LIVE_GAP_MIN = 2;

/**
 * Scheduled Departures for the Now tab: this stop, now .. now + 2 h, minus what live
 * Arrivals already cover. A scheduled time is dropped when it is earlier than the
 * latest live Arrival of its line + destination group + 2 min. A group with no live
 * Arrivals keeps everything. When a live destination matches no GTFS headsign on its
 * line (FGV and GTFS spell some differently), that line's live Arrivals gate by line only.
 * `arrivals` carry `line`, `destination` and `seconds` from `now`. Minutes are Service Day minutes.
 */
export const timetableFill = (lines, calendar, stopId, arrivals, now) => {
  if (!stopId || isExpired(calendar, now)) return [];
  const { key, minutes } = serviceDayOf(now);
  const next = dateOfKey(key);
  next.setDate(next.getDate() + 1);
  const end = minutes + FILL_WINDOW_MIN;
  const deps = [
    ...departuresFor(lines, calendar, stopId, key),
    ...departuresFor(lines, calendar, stopId, keyOf(next)).map((d) => ({ ...d, min: d.min + 1440 })),
  ].filter((d) => d.min >= minutes && d.min <= end).sort((a, b) => a.min - b.min);

  const groupOf = (d) => `${d.line}|${normalizeAccents(d.headsign)}`;
  const latest = new Map(); // group key -> latest live minute
  const bump = (k, m) => latest.set(k, Math.max(latest.get(k) ?? -Infinity, m));
  for (const a of arrivals) {
    const own = deps.find((d) => String(d.line) === String(a.line) && sameTerminus(a.destination, d.headsign, a.line)); // the timetable's own spelling of the live name
    bump(own ? groupOf(own) : String(a.line), minutes + a.seconds / 60);
  }
  return deps.filter((d) => {
    const live = latest.get(groupOf(d)) ?? latest.get(String(d.line));
    return live === undefined || d.min >= live + FILL_LIVE_GAP_MIN;
  });
};

export const SERVICE_END_GRACE_MIN = 10; // a late last bus may still come

/** True when the timetable says nothing more leaves this stop in today's Service Day. Unknown data is never "ended". */
export const serviceEnded = (lines, calendar, stopId, now) => {
  if (!stopId || !lines.length || isExpired(calendar, now)) return false;
  const { key, minutes } = serviceDayOf(now);
  if (!servicesOnDay(calendar, key).length) return false;
  const known = lines.some(({ patterns }) => patterns.some((p) => {
    const stops = p.s.split(' ');
    const at = stops.indexOf(String(stopId));
    return at >= 0 && at < stops.length - 1;
  }));
  if (!known) return false;
  return !departuresFor(lines, calendar, stopId, key).some((d) => d.min >= minutes - SERVICE_END_GRACE_MIN);
};

const ALL_NIGHT_FROM_MIN = 18 * 60; // the evening the Live tab starts to say it

export const dayBefore = (key) => {
  const d = dateOfKey(key);
  d.setDate(d.getDate() - 1);
  return keyOf(d);
};

/** True while an All-night Service on the Service Days `days` is what to tell about `now`: from 18:00 of the first until the first
 *  timetabled train of the morning after the last (`firstTrain`, Service Day minutes; unknown ends it with the Service Day). */
export const allNightOn = (days, now, firstTrain) => {
  const { key, minutes } = serviceDayOf(now);
  if (days.includes(key)) return key !== days[0] || minutes >= ALL_NIGHT_FROM_MIN;
  return days.includes(dayBefore(key)) && minutes < firstTrain;
};
