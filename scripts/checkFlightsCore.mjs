// The pure part of `npm run check:flights`: counts what one Aena board holds with the app's own reader, and says whether the board is broken.
import { readBoard, isReadable, STATUS_CODES } from '../server/flights/aenaBoard.js';

const warnLess = (fn) => { const warn = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = warn; } }; // the reader logs what we count here

/** @returns {{ rows, flights, unreadable, unknownStatus: string[], airports: Map<string,string> }} */
export function inspectBoard(rows, direction, now) {
  if (!Array.isArray(rows)) throw new Error('not a list');
  const unknownStatus = [...new Set(rows.map((r) => String(r.estado ?? '').trim()).filter((c) => c.toLowerCase() !== 'null' && !(c === '' || STATUS_CODES.includes(c))))].sort();
  const airports = new Map(rows.filter((r) => r.iataOtro).map((r) => [r.iataOtro, r.ciudadIataOtro]));
  return {
    rows: rows.length, unknownStatus, airports,
    flights: warnLess(() => readBoard(rows, direction, now)).length,
    unreadable: rows.filter((r) => !isReadable(r, direction, now)).length,
  };
}

/** A board is broken when it cannot be read, holds no flight, or most of its rows are unreadable. Unknown codes and missing airports are reported, not fatal. */
export function summarize(boards, knownAirports) {
  const lines = [];
  const missing = new Map();
  let broken = 0;
  for (const { name, stats, error } of boards) {
    if (error !== undefined) { broken += 1; lines.push(`BROKEN  ${name.padEnd(11)} ${error}`); continue; }
    const bad = stats.flights === 0 || stats.unreadable * 2 > stats.rows;
    if (bad) broken += 1;
    lines.push(`${bad ? 'BROKEN ' : 'ok     '} ${name.padEnd(11)} ${stats.rows} rows, ${stats.flights} flights, ${stats.unreadable} unreadable rows, unknown status codes: ${stats.unknownStatus.join(', ') || 'none'}`);
    for (const [code, city] of stats.airports) if (!knownAirports.includes(code)) missing.set(code, city);
  }
  lines.push(missing.size ? `airports missing from our table (shown with Aena's name): ${[...missing].map(([c, city]) => `${c} ${city}`).sort().join('; ')}` : 'airports missing from our table: none');
  lines.push(broken ? `\n${broken} board${broken === 1 ? '' : 's'} broken.` : '\nBoth boards can be read.');
  return { lines, code: broken ? 1 : 0 };
}
