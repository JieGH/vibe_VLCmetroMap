// The airport's Timetable (#467, ADR-0032 decision 9): Aena's long list as /api/flight-timetable passes it on -> the plan.
// The list may be hours old, so no status, gate or expected time goes further than this function.
import { readBoard } from '../../server/flights/aenaBoard.js';
import { madridDay } from './operatorNotices.js';

const DAYS = 8;
const TYPES = { departures: 'S', arrivals: 'L' };

/** The planned flights of today and the next seven days in Madrid, or null when there is no data. */
export const readTimetable = (text, direction, now) => {
  let rows;
  try { rows = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(rows)) return null; // also the route's own "no data" and "off" answers
  const today = Date.parse(`${madridDay(now)}T00:00Z`);
  const days = new Set(Array.from({ length: DAYS }, (_, i) => new Date(today + i * 864e5).toISOString().slice(0, 10).split('-').reverse().join('/'))); // Aena's `fecha`
  const flights = readBoard(rows.filter((r) => days.has(r?.fecha)), TYPES[direction], now)
    .map(({ no, also, airline, scheduled, iata, city }) => ({ no, also, airline, scheduled, iata, city }));
  return flights.length ? flights : null;
};
