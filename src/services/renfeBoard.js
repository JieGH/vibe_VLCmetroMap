// Rows of a Renfe Station board (#216, ADR-0020 decisions 12 and 13): the static timetable of today's Service Day,
// re-timed by the live delay (GTFS-RT, else the `salidas` real time), with the platform from `salidas` where it answers, else from the live train's label. Pure: the caller fetches and passes in.
import { departuresFor, serviceDayOf } from './stationTimetable';
import { servicesOnDay, keyOf, dateOfKey } from '../utils/dayKey';
import { STALE_MS } from '../utils/renfeTrains';
import { trainNumber, renfeRawId, isRegionalNumber } from '../utils/renfeTrainNumber';
import stations from '../data/renfe/stations.json';

export const BOARD_ROWS = 14;
/** A Regional trip (every number it is known by is tagged "R"): no board or timetable lists it. */
export const isRegionalTrip = (d) => { const n = d.number ? d.number.split('|') : []; return n.length > 0 && n.every(isRegionalNumber); };
const DWELL_MIN = 1; // a train stays on the board for a minute after its time

const stationNames = new Map(stations.map((s) => [renfeRawId(s.id), s.name]));
const onDay = (timetable, k, stop, arrivals) => departuresFor(timetable.lines, { dates: { [k]: servicesOnDay(timetable.calendar, k) } }, stop, k, arrivals);

// Renfe's trip_updates carries no delay (#253): it is the predicted arrival minus the timetable's, at that stop, on the train's Service Day.
// shortcut: a late train crossing 04:00 into the next Service Day finds no timetable time and stays scheduled; look up the
// previous Service Day if field tests show it matters.
/** The trains with `delaySec` worked out from `nextArrival` where the feed gave none; the board, the markers and the train panel share it.
 *  `arrivals`: against the Scheduled Arrival, which is earlier than the departure where the train waits at the stop (#464). */
export const withTimetableDelay = (trains, timetable, arrivals = false) => trains.map((t) => {
  if (t.delaySec != null || !t.nextArrival) return t;
  const at = new Date(t.nextArrival.at);
  const day = serviceDayOf(at);
  const stop = renfeRawId(t.nextArrival.stopId);
  const mine = (d) => d.number?.split('|').includes(trainNumber(t.tripId));
  // The second lookup: its last stop, which has no departure (arrivals: its first stop, which has no arrival).
  const sched = onDay(timetable, day.key, stop, arrivals).find(mine) ?? onDay(timetable, day.key, stop, !arrivals).find(mine);
  // Never negative: a train arriving early at a stop it leaves on time (the platform wait) is not ahead of its timetable.
  return { ...t, delaySec: sched ? Math.max(0, day.minutes * 60 + at.getSeconds() - sched.min * 60) : null };
});

// The platform label of a live train is the one of its next stop.
const platformHere = (train, stationId) => (train?.nextStop && renfeRawId(train.nextStop) === String(stationId) ? train.platform : undefined);

// Adif's own short spellings of long names in avld.json (ADR-0030 decision 15); a screen reader hears the full one.
const SHORT_NAMES = {
  'Alacant/Alicante Terminal': 'Alacant/Alicante Term.',
  'Córdoba Julio Anguita': 'Córdoba JA',
  'Madrid Chamartín Clara Campoamor': 'Madrid Chamartín Cl.C.',
  'Madrid Puerta de Atocha-Almudena Grandes': 'Madrid Pta. de Atocha',
};

// The bundled long-distance trains of an All-trains station (#465, ADR-0032): plan only, so no delay, platform or live mark.
// `days` has one character per day from `first` and ends with the data's last day, so nothing runs after it.
const longDistanceOn = ({ first, rows }, k, add, arrivals) => {
  const day = Math.round((dateOfKey(k) - dateOfKey(first)) / 86_400_000);
  const time = arrivals ? 'arr' : 'dep'; // no `arr` where the train starts, no `dep` where it ends
  return rows.filter((r) => r.days[day] === '1' && r[time] != null).map((r) => {
    const number = r.number.split('|')[0];
    const min = r[time] + add;
    const destination = arrivals ? r.from : r.to;
    return { key: `ld-${number}-${min}`, product: r.product, company: 'Renfe', number, numbers: r.number.split('|'), destination, shortName: SHORT_NAMES[destination], min, scheduledMin: min, delayMin: 0, live: false, tomorrow: add > 0 };
  });
};

/** The plan of one Service Day for the Timetable tab (#466): every Cercanías train of the stop and, with `longDistance`, the bundled
 *  long-distance ones, in time order. `line` is what the filter and Last trains group by: the line, or the product. `cancelled`: only for today. */
export function renfeTimetableRows({ timetable, stationId, dayKey, arrivals = false, longDistance, cancelled = new Set() }) {
  const cercanias = onDay(timetable, dayKey, String(stationId), arrivals).filter((d) => !isRegionalTrip(d)).map((d) => {
    const numbers = d.number ? d.number.split('|') : [];
    return {
      ...d,
      // The last arrival is the last of its line, whichever way the train goes on and however early it started.
      ...(arrivals && { next: undefined, start: undefined, lineLast: undefined }),
      destination: arrivals ? stationNames.get(d.stops[0]) : d.headsign,
      number: numbers[0],
      numbers,
      cancelled: numbers.some((n) => cancelled.has(n)),
    };
  });
  const far = longDistance ? longDistanceOn(longDistance, dayKey, 0, arrivals).map((r) => ({ ...r, line: r.product })) : [];
  return [...cercanias, ...far].sort((a, b) => a.min - b.min);
}

/**
 * @param {{ timetable: {calendar, lines}, stationId: string, now: Date, trains: object[], salidas: object[] }} args
 *   `trains` from fetchRenfeTrains, `salidas` from fetchRenfeSalidas; both may be empty (feed down). `withPassed`: a train already past this station
 *   comes back as `{ passed: true, line, number, min }` and the list is not cut (the journey planner drops those trips, #237).
 *   `cancelled`: numbers of Cancelled Trains (cancelledTrainNumbers); today's rows of those come back `cancelled: true`, on time and with no live mark or platform (#287). The journey planner passes them too (#288).
 *   `arrivals`: the trains that come in instead, under the name of their first stop (#464).
 *   `longDistance`: `{ first, rows }`, this station's rows of avld.json, to list beside the Cercanías trains (#465).
 * @returns rows `{ key, line, destination, min, scheduledMin, delayMin, live, tomorrow, platform?, cancelled? }`, sorted by new time;
 *   a long-distance row has `product`, `company` and `number` instead of `line`.
 */
export function renfeBoardRows({ timetable, stationId, now, trains = [], salidas = [], cancelled = new Set(), withPassed = false, arrivals = false, longDistance }) {
  const { key, minutes } = serviceDayOf(now);
  // Late in the evening the board fills from the next Service Day, as the Metro and MetroBus Now tab does (timetableFill).
  const nextDate = dateOfKey(key);
  nextDate.setDate(nextDate.getDate() + 1);
  const nextKey = keyOf(nextDate);
  const on = (k, add) => onDay(timetable, k, String(stationId), arrivals).map((d) => ({ ...d, min: d.min + add, tomorrow: add > 0 }));
  const deps = [...on(key, 0), ...on(nextKey, 1440)];
  // A train with an old fix is no live train (ADR-0020); a missing ts (0 or NaN, never a real time) counts as fresh.
  const heard = trains.filter((t) => !t.ts || now.getTime() - t.ts <= STALE_MS);
  const withDelay = withTimetableDelay(heard, timetable, arrivals);
  const liveByNumber = new Map(withDelay.filter((t) => t.delaySec != null).map((t) => [trainNumber(t.tripId), t]));
  // No GTFS-RT delay: the salidas row's real time (#254). salidas is this station's departures, assumed to drop a train once it
  // leaves, so the train counts as not yet past here. A departure delay says nothing about an arrival.
  for (const s of arrivals ? [] : salidas) {
    const n = trainNumber(s.tripId);
    if (s.delaySec != null && !liveByNumber.has(n)) liveByNumber.set(n, { delaySec: s.delaySec, nextStop: String(stationId) });
  }
  const platformByNumber = new Map(salidas.filter((s) => s.platform).map((s) => [trainNumber(s.tripId), s.platform]));
  const nameByNumber = new Map(salidas.filter((s) => s.destination).map((s) => [trainNumber(s.tripId), s.destination]));
  const far = longDistance ? [...longDistanceOn(longDistance, key, 0, arrivals), ...longDistanceOn(longDistance, nextKey, 1440, arrivals)] : [];
  return deps
    .map((d) => {
      // A trip carries every number it is known by, "35419|14419" (Cercanias and regional number of one train).
      const numbers = d.number ? d.number.split('|') : [];
      if (isRegionalTrip(d)) return null;
      // For an arrival the name is where the train comes from. salidas names destinations, and its platform is of the departure.
      const destination = arrivals ? stationNames.get(d.stops[0]) : numbers.map((n) => nameByNumber.get(n)).find(Boolean) ?? d.headsign; // live names are the standard
      const rowKey = `${d.line}-${d.number ?? d.start}-${d.min}`;
      // The feed names no running day, so a cancellation holds for today's Service Day only.
      if (!d.tomorrow && numbers.some((n) => cancelled.has(n))) {
        return { key: rowKey, line: d.line, destination, number: numbers[0], numbers, min: d.min, scheduledMin: d.min, delayMin: 0, live: false, tomorrow: false, cancelled: true };
      }
      const train = d.tomorrow ? null : numbers.map((n) => liveByNumber.get(n)).find(Boolean);
      // The next-stop delay holds for every later stop, but not for the stops the train has already passed.
      const nextAt = train?.nextStop ? d.stops.indexOf(renfeRawId(train.nextStop)) : -1;
      const live = nextAt !== -1 && nextAt <= d.at;
      if (nextAt > d.at) return withPassed ? { passed: true, line: d.line, number: numbers[0], min: d.min } : null; // already past this station
      const delayMin = live ? Math.round(train.delaySec / 60) : 0;
      // An arrival's platform is the live train's only, and that train is today's.
      const platform = arrivals
        ? (d.tomorrow ? undefined : numbers.map((n) => platformHere(heard.find((h) => trainNumber(h.tripId) === n), stationId)).find(Boolean))
        : numbers.map((n) => platformByNumber.get(n)).find(Boolean) ?? platformHere(train, stationId);
      return {
        key: rowKey, line: d.line, destination, number: numbers[0], numbers,
        min: d.min + delayMin, scheduledMin: d.min, delayMin, live, tomorrow: d.tomorrow, ...(platform && { platform }),
      };
    })
    .concat(far)
    .filter((r) => r && (r.cancelled ? withPassed || r.min > minutes : r.min >= minutes - DWELL_MIN)) // a Cancelled Train leaves a board at its scheduled time; the Journey keeps it, or it would count as missed (#288)
    .sort((a, b) => a.min - b.min)
    .slice(0, withPassed ? undefined : BOARD_ROWS);
}

/** An Adif row of the All-trains Board is a Cancelled Train when it is a Cercanías row (a C line) of the current Service Day whose number the feed cancels (#287). */
export const isCancelledAdifRow = (r, cancelled, nowMs) => Boolean(r.line && cancelled
  && (cancelled.has(r.number) || cancelled.has(r.technicalNumber))
  && serviceDayOf(new Date(r.scheduledMs)).key === serviceDayOf(new Date(nowMs)).key);
