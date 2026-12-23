// Which Flights have left the Flight Board (ADR-0027 decision 9). The server applies it on every read and the app applies it
// between polls, so a flight does not wait for the next answer to go.
import { madridDay } from './operatorNotices.js';
const MIN = 60_000;

// shortcut: Aena has no departure or bags time, so a departed flight's expected time stands for when it left and an arrival's
// expected time for its bags; upgrade if a real moment is ever recorded.
const leavesAt = (f) => {
  if (f.status === 'cancelled') return f.scheduled + 120 * MIN;
  // The upper bound: no other flight stays more than 3 hours past its time, whatever its status says.
  const bound = (f.expected ?? f.scheduled) + 180 * MIN;
  if (f.status === 'departed') return Math.min(bound, f.expected + 15 * MIN);
  if (f.status === 'bags' || f.status === 'finished') return Math.min(bound, f.expected + 30 * MIN);
  return bound;
};

// Aena sends three calendar days; the board ends with the end of tomorrow. Compared as Madrid dates, so a 23 or 25 hour day needs no arithmetic on hours.
const tomorrowOf = (now) => new Date(Date.parse(`${madridDay(now)}T00:00Z`) + 864e5).toISOString().slice(0, 10);

export const onBoard = (flights, now) => {
  const last = tomorrowOf(now);
  return flights.filter((f) => now < leavesAt(f) && madridDay(f.scheduled) <= last);
};

// shortcut: Aena names the desks but not when they open or close, so the usual hours stand in: from 3 hours before the scheduled time to 60 minutes
// before it (Ryanair's limit, the earliest we found). A late flight does not move them. Upgrade to hours per airline if a source gives them.
const BEFORE_BOARDING = new Set(['scheduled', 'ontime', 'delayed', 'newgate']);
export const checkInOpen = (f, now) => Boolean(f.desks) && BEFORE_BOARDING.has(f.status) && now >= f.scheduled - 180 * MIN && now < f.scheduled - 60 * MIN;

/** The identity of a Flight: its alphabetically first number (Aena may send the rows of a codeshare group in any order) and its scheduled time. */
export const flightKey = (f) => `${[f.no, ...(f.also ?? [])].sort()[0]}-${f.scheduled}`;

// Madrid time on any device, in 24 hours, as the airport shows it.
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const clock = (ms) => clockFormat.format(ms);

/** Android Back asks the board to peel a layer first: a cancelled event means it did, so the app leaves the board open. */
export const FLIGHT_BACK = 'flightboard:back';
