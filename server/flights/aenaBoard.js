// Aena's rows for one airport board -> Flights (CONTEXT.md, ADR-0027). Pure: no network, no clock of its own.
const MIN = 60_000;
const HOUR = 60 * MIN;

// Aena sends Madrid wall time without an offset. The machine's zone is never used.
const wallFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});
// The offset only changes on a whole UTC hour, and Intl is the costly part (Cloudflare's free plan allows 10 ms of CPU a request), so it is asked once per hour.
const offsets = new Map();
const madridOffset = (utc) => {
  const hour = utc - (((utc % HOUR) + HOUR) % HOUR);
  let o = offsets.get(hour);
  if (o === undefined) {
    if (offsets.size >= 500) offsets.clear(); // a board spans a few days; this only guards a long-lived process
    const p = Object.fromEntries(wallFmt.formatToParts(new Date(hour)).map((x) => [x.type, Number(x.value)]));
    o = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - hour;
    offsets.set(hour, o);
  }
  return o;
};
// A wall time that happens twice (the autumn night) goes to the occurrence nearest `near`. One that never happens
// (the spring night) is read with the winter offset.
const wallToMs = (y, mo, d, h, mi, near) => {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const hits = [60 * MIN, 120 * MIN].map((o) => guess - o).filter((c) => guess - c === madridOffset(c));
  if (!hits.length) return guess - 60 * MIN;
  return hits.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
};
const parseWall = (date, time, near) => {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date ?? '');
  const t = /^(\d{2}):(\d{2})/.exec(time ?? '');
  return d && t ? wallToMs(+d[3], +d[2], +d[1], +t[1], +t[2], near) : null;
};

// A value is missing as an empty string, the text "null" or no field.
const clean = (v) => {
  const s = v == null ? '' : String(v).trim();
  return s === '' || s.toLowerCase() === 'null' ? null : s;
};
const joinUnique = (...v) => [...new Set(v.map(clean).filter(Boolean))].join(' / ') || null;

const SMALL = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'i', 'a', 'en', 'of', 'the', 'and']);
// 'ROMA /FIUMICINO' -> 'Roma / Fiumicino'. Aena's name, tidied; names in three languages come with #307.
const tidyCity = (raw) => {
  const s = clean(raw);
  if (!s) return null;
  const spaced = s.toLowerCase().replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ');
  return spaced.replace(/(^|[\s\-/(.])([a-zà-ÿ])([a-zà-ÿ]*)/g, (m, pre, first, rest, off, str) => (off > 0 && SMALL.has(first + rest) && pre === ' ' && !/\/\s*$/.test(str.slice(0, off)) ? m : pre + first.toUpperCase() + rest));
};

// Codes are from docs/research/airport-flights-sources.md. LSC (seen at Madrid, meaning unconfirmed) is read as last call.
// Codes that no source documents are not guessed: they read as scheduled and are logged.
const STATUS = {
  SCH: 'scheduled', '': 'scheduled', INI: 'ontime', HOR: 'ontime', RET: 'delayed', EMB: 'boarding', ULL: 'lastcall', LSC: 'lastcall',
  CER: 'closed', RDY: 'ready', NPT: 'newgate', NPR: 'newgate', FLY: 'air', FNL: 'approaching', LND: 'landed', IBK: 'bags',
  CAN: 'cancelled', DES: 'diverted',
};
const warned = new Set();
const statusOf = (rawCode, direction) => {
  const code = clean(rawCode) ?? '';
  if (code === 'BOR') return direction === 'S' ? 'departed' : 'finished';
  if (STATUS[code]) return STATUS[code];
  if (!warned.has(code)) { warned.add(code); console.warn(`flights: unknown Aena status code "${code}", shown as scheduled`); }
  return 'scheduled';
};

// Aena adds its own code to some names: "Wizz Air Malta (WMT)".
const tidyAirline = (raw) => clean(raw)?.replace(/\s*\([A-Z0-9]{2,4}\)$/, '') || null;

const rowToFlight = (r, direction, now) => {
  const codes = (clean(r.codigosCompania) ?? '').split(',');
  const iata = clean(r.iataCompania) ?? clean(codes[0]);
  const icao = clean(codes[1]) ?? clean(r.oaciCompania); // the operator: IB2433 flies as Air Nostrum (ANE), not IBE
  const numVuelo = clean(r.numVuelo);
  const scheduled = parseWall(r.fecha, r.horaProgramada, now);
  if (!numVuelo || scheduled === null) return null;
  const expected = parseWall(clean(r.fechaEstimada) ?? r.fecha, r.horaEstimada, scheduled) ?? scheduled;
  const status = statusOf(r.estado, direction);
  const cancelled = status === 'cancelled';
  const from = clean(r.mostradorDesde);
  const to = clean(r.mostradorHasta);
  return {
    flight: {
      no: `${iata ?? ''}${numVuelo}`, also: [], icao, airline: tidyAirline(r.nombreCompania), scheduled,
      // A Cancelled Flight keeps an estimated time in the feed, often a day later: it is not a delay.
      expected: cancelled ? null : expected, delay: cancelled ? null : Math.round((expected - scheduled) / MIN), status,
      iata: clean(r.iataOtro), city: tidyCity(r.ciudadIataOtro), type: clean(r.tipoAeronave), terminal: clean(r.terminal),
      gate: joinUnique(r.puertaPrimera, r.puertaSegunda), desks: from && to && from !== to ? `${from}-${to}` : from ?? to,
      belt: joinUnique(r.cintaPrimera, r.cintaSegunda), hall: joinUnique(r.salaPrimera, r.salaSegunda),
    },
    // Codeshares share these; gate and belt may differ between them, so they are not part of it.
    key: [scheduled, expected, clean(r.iataOtro), clean(r.tipoAeronave)].join('|'),
    airline: icao ?? iata ?? clean(r.nombreCompania) ?? '?',
  };
};

/** For `npm run check:flights`: the status codes this reader knows, and whether it can read one row. */
export const STATUS_CODES = ['BOR', ...Object.keys(STATUS)];
export const isReadable = (row, direction, now) => rowToFlight(row, direction, now) !== null;

/** Rows of one board (direction 'S' departures, 'L' arrivals) -> flights by scheduled time. `now` only settles the autumn double hour. */
export const readBoard = (rows, direction, now) => {
  const groups = new Map();
  const flights = [];
  let dropped = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const r = rowToFlight(row, direction, now);
    if (!r) { dropped += 1; continue; }
    const list = groups.get(r.key) ?? [];
    groups.set(r.key, list);
    const into = list.find((g) => !g.airlines.has(r.airline)); // two rows of one airline are two flights
    if (!into) {
      list.push({ flight: r.flight, airlines: new Set([r.airline]) });
      flights.push(r.flight);
      continue;
    }
    into.airlines.add(r.airline);
    if (r.flight.no !== into.flight.no && !into.flight.also.includes(r.flight.no)) into.flight.also.push(r.flight.no);
    for (const k of ['gate', 'desks', 'belt', 'hall', 'terminal']) into.flight[k] ??= r.flight[k];
  }
  if (dropped) console.warn(`flights: ${dropped} Aena rows without a flight number or time were dropped`);
  return flights.sort((a, b) => a.scheduled - b.scheduled);
};
