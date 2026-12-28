// The airport's Timetable (#467, ADR-0032 decision 9): Aena's long list as /api/flight-timetable passes it on -> the plan.
// The list may be hours old, so no status, gate or expected time goes further than this function.
import { readBoard } from '../../server/flights/aenaBoard.js';
import { madridDay } from './operatorNotices.js';

const DAYS = 8; // the day sheet's; one more is kept, so a board left open past midnight still has its last day
const TYPES = { departures: 'S', arrivals: 'L' };

/** The planned flights of today and the next eight days in Madrid, or null when there is no data. */
export const readTimetable = (text, direction, now) => {
  let rows;
  try { rows = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(rows)) return null; // also the route's own "no data" and "off" answers
  const today = Date.parse(`${madridDay(now)}T00:00Z`);
  const days = new Set(Array.from({ length: DAYS + 1 }, (_, i) => new Date(today + i * 864e5).toISOString().slice(0, 10).split('-').reverse().join('/'))); // Aena's `fecha`
  // Aena lists some flights twice, under two aircraft codes (738W and 73H), and readBoard would take them for two. The first row stays.
  const listed = new Map();
  for (const r of rows) {
    if (!days.has(r?.fecha)) continue;
    const key = [r.iataCompania, r.numVuelo, r.fecha, r.horaProgramada, r.iataOtro].join('|');
    if (!listed.has(key)) listed.set(key, r);
  }
  const flights = readBoard([...listed.values()], TYPES[direction], now)
    .map(({ no, also, airline, scheduled, iata, city }) => ({ no, also, airline, scheduled, iata, city }));
  return flights.length ? flights : null;
};
