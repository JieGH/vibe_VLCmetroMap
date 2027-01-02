// The airport's second source (ADR-0026, ADR-0027): what our own Flight Board says about cancelled or diverted flights today. Server only.
import { createFlights } from '../../server/flights/flights.js';
import { madridDay } from '../../src/utils/operatorNotices.js';

const FLIGHTS_LINK = 'https://www.aena.es/es/infovuelos.html';

const handlers = new WeakMap(); // one Flight Board handler per fetch, so its in-memory cache and lag guard are the board's
const LABEL = {
  es: (c, n) => `Cancelados o desviados: ${c} de los ${n} vuelos del panel de hoy`,
  ca: (c, n) => `Cancel·lats o desviats: ${c} dels ${n} vols del panell de hui`,
  en: (c, n) => `Cancelled or diverted: ${c} of the ${n} flights on today's board`,
};

export const airportFlights = {
  key: 'airport-flights',
  network: 'airport',
  ttlMs: 2 * 60 * 1000,
  read: async (fetch) => {
    if (!handlers.has(fetch)) handlers.set(fetch, createFlights({ fetch }));
    const body = await (await handlers.get(fetch)(new Request('https://xarxa.net/api/flights'))).json();
    const boards = [body.departures?.flights, body.arrivals?.flights];
    const present = boards.filter(Array.isArray);
    if (!present.length) throw new Error('no flight board could be read');
    const today = madridDay(Date.now());
    const flights = present.flat().filter((f) => madridDay(f.scheduled) === today);
    const count = flights.filter((f) => f.status === 'cancelled' || f.status === 'diverted').length;
    const partial = present.length < boards.length;
    if (!count) return partial ? { notices: [], partial } : [];
    const n = flights.length;
    // shortcut: the threshold (at least 10 flights and 10 % of the board) is our estimate; upgrade when a recorded day shows what a disrupted one looks like.
    const kind = count >= 10 && count >= n / 10 ? 'disruption' : 'info';
    const notices = [{ id: 'airport-flights', kind, lines: [], start: null, end: null, link: FLIGHTS_LINK,
      texts: Object.fromEntries(Object.entries(LABEL).map(([l, f]) => [l, { title: f(count, n), body: '', link: FLIGHTS_LINK }])) }];
    return partial ? { notices, partial } : notices;
  },
};
