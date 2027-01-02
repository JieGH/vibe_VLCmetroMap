// Flight Check (#309, ADR-0027): `npm run check:flights` reads Aena's live departures and arrivals for Valencia the way the server does (same address, no User-Agent,
// one request per direction, and one for the list the app reads itself), with the app's own reader, and says how many rows and flights it holds, how many rows it cannot read, which status codes it does not know
// and which airports are missing from our table. Exits 1 when a board is broken.
import { AIRPORT_CODES } from '../src/utils/airportNames.js';
import { askAena, isWholeList } from '../server/flights/askAena.js';
import { readTimetable } from '../src/utils/flightTimetable.js';
import { DESKTOP_USER_AGENT } from '../src/utils/userAgent.js';
import { inspectBoard, summarize } from './checkFlightsCore.mjs';

const read = async (name, type) => {
  try {
    const res = await fetch(`https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}&dosDias=si&t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { name, stats: inspectBoard(await res.json(), type, Date.now()) };
  } catch (err) { return { name, error: err?.message ?? String(err) }; }
};

// The app's Direct Read of the Timetable (#572) is another request: the long list, with a desktop User-Agent, taken only when whole.
const readDirect = async () => {
  const name = 'app direct';
  try {
    const res = await askAena(fetch, 'S', Date.now(), '', { headers: { 'User-Agent': DESKTOP_USER_AGENT }, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    if (!isWholeList(text)) throw new Error('not a whole list');
    if (!readTimetable(text, 'departures', Date.now())) throw new Error('no planned flight');
    return { name, stats: inspectBoard(JSON.parse(text), 'S', Date.now()) };
  } catch (err) { return { name, error: err?.message ?? String(err) }; }
};

const { lines, code } = summarize(await Promise.all([read('departures', 'S'), read('arrivals', 'L'), readDirect()]), AIRPORT_CODES);
console.log(lines.join('\n'));
process.exit(code);
