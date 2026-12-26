// The airport's notices (ADR-0026, ADR-0027): the notices on Aena's page of Valencia airport, and what our own Flight Board says about cancelled
// or diverted flights today. Both are Aena's data, so the owner's off switch of the Flight Board stops them too (see service-status.js).
import { plain, titled, uniqueIds, readAll, pairLists } from './text.js';
import { createFlights } from '../../server/flights/flights.js';
import { madridDay, noticeKind } from '../../src/utils/operatorNotices.js';

// Valencian is `va` at Aena (`ca` is a 404).
export const PAGE = { es: 'https://www.aena.es/es/valencia.html', ca: 'https://www.aena.es/va/valencia.html', en: 'https://www.aena.es/en/valencia.html' };
const FLIGHTS_LINK = 'https://www.aena.es/es/infovuelos.html';

/** The notices of one page: [{ title, body }] (a notice is one `<article class="nivel-… aviso">`). Throws when it is not the airport page,
 *  or when the notices section has text but no notice could be read. */
export function parseAirportPage(html) {
  if (!html.includes('aeropuerto-home')) throw new Error('not the airport page');
  const from = html.indexOf('<section id="avisos"');
  if (from < 0) return [];
  const section = html.slice(from, html.indexOf('</section>', from)).replace(/<style\b[\s\S]*?<\/style>/g, '');
  // An article of a notice has a nested one in its lightbox, so the notices are cut at the start of the next.
  const items = section.split(/(?=<article class="nivel-[^"]*\baviso\b)/).slice(1).flatMap((chunk) => {
    const title = plain(/<div class="titulo">([\s\S]*?)<\/div>/.exec(chunk)?.[1] ?? '');
    const text = /<span class="texto-aviso">([\s\S]*)/.exec(chunk)?.[1] ?? '';
    const body = plain(text.split('<div class="lightbox"')[0]);
    return title || body ? [{ title: title || body, body: body === title ? '' : body }] : [];
  });
  if (!items.length && plain(section)) throw new Error('text in the notices section but no notice could be read');
  return items;
}

export const airportNotices = {
  key: 'airport-notices',
  network: 'airport',
  ttlMs: 10 * 60 * 1000,
  read: async (fetch) => {
    const parsed = (await readAll(fetch, (l) => PAGE[l], 'text/html')).flatMap(([l, html]) => {
      try { return [[l, parseAirportPage(html)]]; } catch { return []; }
    });
    if (!parsed.length) throw new Error('none of the airport pages could be read');
    return uniqueIds(pairLists(parsed).map((group, i) => {
      const texts = Object.fromEntries(Object.entries(group).map(([l, { title, body }]) => [l, { ...titled(title, body), link: PAGE[l] }]));
      // Aena marks travel advice (Brexit, mpox, entry permits) as urgent, so its level says nothing about operations: the words decide, and an unknown text is information.
      return { id: `airport-${i}`, kind: noticeKind({ texts }, 'info') === 'info' ? 'info' : null, lines: [], start: null, end: null, texts, link: PAGE.es };
    }));
  },
};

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
