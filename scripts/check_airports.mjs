// Airport Check (#307): `npm run check:airports` reads Aena's 14-day feed for Valencia (one request per direction, no dosDias, no User-Agent)
// and lists the airports that are missing from src/utils/airportNames.js. Exits 1 when some are missing, 2 when the feed could not be read or holds no airport.
import { AIRPORT_CODES } from '../src/utils/airportNames.js';

const feed = async (type) => {
  const res = await fetch(`https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}&t=${Date.now()}`);
  if (!res.ok) throw new Error(`Aena answered ${res.status} for flightType=${type}`);
  return JSON.parse(await res.text());
};

let rows;
try { rows = (await Promise.all(['S', 'L'].map(feed))).flat(); } catch (e) { console.error(`Could not read the Aena feed: ${e.message}`); process.exit(2); }

const seen = new Map();
for (const r of rows) if (r.iataOtro && !seen.has(r.iataOtro)) seen.set(r.iataOtro, r.ciudadIataOtro);
// An empty read (a changed feed, an error page that parsed) would otherwise look like a table with nothing missing.
if (!seen.size) { console.error('Could not read any airport from the Aena feed.'); process.exit(2); }
const missing = [...seen].filter(([code]) => !AIRPORT_CODES.includes(code)).sort();
console.log(`${seen.size} airports in the feed, ${AIRPORT_CODES.length} in the table.`);
for (const [code, city] of missing) console.log(`missing: ${code}  ${city}`);
process.exit(missing.length ? 1 : 0);
