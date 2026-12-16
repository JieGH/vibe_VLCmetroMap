// Rows of a Renfe Station board (#216, ADR-0020 decisions 12 and 13): the static timetable of today's Service Day,
// re-timed by the live delay, with the platform from `salidas` where it answers. Pure: the caller fetches and passes in.
import { departuresFor, serviceDayOf } from './stationTimetable';
import { servicesOnDay } from '../utils/dayKey';
import { trainNumber } from '../utils/renfeTrainNumber';

export const BOARD_ROWS = 14;
const DWELL_MIN = 1; // a train stays on the board for a minute after its time

/**
 * @param {{ timetable: {calendar, lines}, stationId: string, now: Date, trains: object[], salidas: object[] }} args
 *   `trains` from fetchRenfeTrains, `salidas` from fetchRenfeSalidas; both may be empty (feed down).
 * @returns rows `{ key, line, destination, min, scheduledMin, delayMin, live, platform? }`, sorted by new time.
 */
export function renfeBoardRows({ timetable, stationId, now, trains = [], salidas = [] }) {
  const { key, minutes } = serviceDayOf(now);
  const deps = departuresFor(timetable.lines, { dates: { [key]: servicesOnDay(timetable.calendar, key) } }, String(stationId), key);
  const liveByNumber = new Map(trains.filter((t) => t.delaySec != null).map((t) => [trainNumber(t.tripId), t]));
  const platformByNumber = new Map(salidas.filter((s) => s.platform).map((s) => [trainNumber(s.tripId), s.platform]));
  return deps
    .map((d) => {
      const train = d.number ? liveByNumber.get(d.number) : null;
      // The next-stop delay holds for every later stop, but not for the stops the train has already passed.
      const nextAt = train?.nextStop ? d.stops.indexOf(train.nextStop.replace('renfe:', '')) : -1;
      const live = nextAt !== -1 && nextAt <= d.at;
      const delayMin = live ? Math.round(train.delaySec / 60) : 0;
      const platform = platformByNumber.get(d.number);
      return {
        key: `${d.line}-${d.number ?? d.start}-${d.min}`, line: d.line, destination: d.headsign,
        min: d.min + delayMin, scheduledMin: d.min, delayMin, live, ...(platform && { platform }),
      };
    })
    .filter((r) => r.min >= minutes - DWELL_MIN)
    .sort((a, b) => a.min - b.min)
    .slice(0, BOARD_ROWS);
}
