// Flight Check (#309, ADR-0027): `npm run check:flights` reads Aena's live departures and arrivals for Valencia the way the server does (same address, no User-Agent,
// one request per direction), with the app's own reader, and says how many rows and flights it holds, how many rows it cannot read, which status codes it does not know
// and which airports are missing from our table. Exits 1 when a board is broken.
import { AIRPORT_CODES } from '../src/utils/airportNames.js';
import { inspectBoard, summarize } from './checkFlightsCore.mjs';

const read = async (name, type) => {
  try {
    const res = await fetch(`https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}&dosDias=si&t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { name, stats: inspectBoard(await res.json(), type, Date.now()) };
  } catch (err) { return { name, error: err?.message ?? String(err) }; }
};

const { lines, code } = summarize(await Promise.all([read('departures', 'S'), read('arrivals', 'L')]), AIRPORT_CODES);
console.log(lines.join('\n'));
process.exit(code);
