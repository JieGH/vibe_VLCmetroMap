// The airport's Timetable (#467, ADR-0032 decision 9): the planned flights of one direction for today and the next seven days in Madrid,
// for Cloudflare, the LAN server and Vite dev. Only the plan leaves the server, because the kept copy may be hours old.
import { createClaimedReader } from '../claimedRead.js';
import { readBoard } from './aenaBoard.js';
import { askAena } from './flights.js';
import { madridDay } from '../../src/utils/operatorNotices.js';

const TTL_MS = 60 * 60_000; // also how long a failed read waits before the next try
const STALE_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 10_000; // the long list is about 2.2 MB
const DAYS = 8;
const TYPES = { departures: 'S', arrivals: 'L' };
const NO_DATA = '{"checkedAt":null,"flights":null}';

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const plan = ({ no, also, airline, scheduled, iata, city }) => ({ no, also, airline, scheduled, iata, city });

export const createTimetable = ({ fetch, now = Date.now, cache = globalThis.caches?.default } = {}) => {
  const claimed = createClaimedReader({ name: 'flight-timetable', now, cache, staleMs: STALE_MS, timeoutMs: TIMEOUT_MS, single: true });

  // Each day is kept as ready-made JSON, so serving it costs next to no processor time (Cloudflare's free plan allows 10 ms a request).
  const run = (type) => async () => {
    const res = await askAena(fetch, type, now()); // without dosDias=si Aena sends 14 days
    if (!res.headers.get('Content-Type')?.includes('json')) throw new Error('not JSON');
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('not a list');
    const at = now();
    const wanted = new Map(); // Aena's `fecha` -> that day's rows. Kept past the eight days by what an answer can age.
    for (let day = madridDay(at), last = addDays(madridDay(at + STALE_MS), DAYS - 1); day <= last; day = addDays(day, 1)) {
      wanted.set(day.split('-').reverse().join('/'), { day, rows: [] });
    }
    for (const row of rows) wanted.get(row?.fecha)?.rows.push(row);
    const days = {};
    for (const { day, rows: of } of wanted.values()) {
      const flights = readBoard(of, type, at);
      if (flights.length) days[day] = JSON.stringify(flights.map(plan)).slice(1, -1);
    }
    if (!Object.keys(days).length) throw new Error('no readable row');
    return { days };
  };

  const body = (good) => {
    if (!good) return NO_DATA;
    const today = madridDay(now());
    const last = addDays(today, DAYS - 1);
    const flights = Object.entries(good.days).filter(([day]) => day >= today && day <= last).map(([, json]) => json);
    return `{"checkedAt":"${new Date(good.at).toISOString()}","flights":[${flights.join(',')}]}`;
  };

  return async (req, ctx) => {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (req.method !== 'GET') return new Response('{"error":"Method not allowed"}', { status: 405, headers });
    if (process.env.FLIGHT_BOARD_OFF === '1') return new Response('{"off":true}', { headers });
    const direction = new URL(req.url).searchParams.get('direction');
    if (!Object.hasOwn(TYPES, direction)) return new Response('{"error":"direction must be departures or arrivals"}', { status: 400, headers });
    const good = await claimed({ key: direction, ttlMs: TTL_MS, run: run(TYPES[direction]) }, ctx).catch(() => null);
    return new Response(body(good), { headers });
  };
};

export default createTimetable({ fetch: (...args) => fetch(...args) });
