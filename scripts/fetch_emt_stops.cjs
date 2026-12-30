// Fetches real EMT Valencia bus stops from the official Valencia Open Data Geoportal
// and writes them to src/data/emt_stops.json.
//
// Source: Geoportal del Ayuntamiento de València - OpenData Tráfico layer 226 (Paradas de autobús EMT)
// URL: https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/226/query?where=1=1&outFields=*&f=geojson
//
// The `lines` of a stop are not the city's: layer 226 lists EMT's sublines (79/80 = C2, 89/90 = C3).
// They are those of src/data/stop-timetables that call there from today to the end of the feed.
// Layer 226 also lacks some stops those timetables serve (#251). supplementStops adds them
// from the newest GTFS stops.txt.
//
// Usage: node scripts/fetch_emt_stops.cjs [--supplement-only]   (the flag skips the fetch)
// Run it after `npm run build:stop-timetables` too.

const https = require('https');
const fs = require('fs');
const path = require('path');
const { newestFeed, splitCsvLine } = require('./build_stop_timetables.cjs');

const GEOJSON_URL = 'https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/226/query?where=1=1&outFields=*&f=geojson';
const OUTPUT_FILE = path.resolve(__dirname, '../src/data/emt_stops.json');

const SUBLINES = { 79: 'C2', 80: 'C2', 89: 'C3', 90: 'C3' };
const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** { code: [lines] } from stop-timetable files: the lines with a departure or arrival on a Service Day from `today` (YYYYMMDD). */
const stopLines = (timetables, dates, today) => {
  const running = new Set(Object.entries(dates).filter(([day]) => day >= today).flatMap(([, services]) => services));
  const byStop = {};
  for (const { line, patterns, starts } of timetables) {
    for (const service of Object.keys(starts).filter((s) => running.has(s))) {
      for (const idx of Object.keys(starts[service])) for (const code of patterns[idx].s.split(' ')) (byStop[code] ||= new Set()).add(line);
    }
  }
  return Object.fromEntries(Object.entries(byStop).map(([code, set]) => [code, [...set].sort(byNumber)]));
};

/** The stops with their lines from `linesByStop`. A stop it lacks keeps its own, sublines renamed. An unchanged set keeps its order. */
const applyLines = (stops, linesByStop) => stops.map((s) => {
  const lines = linesByStop[s.stopCode] ?? [...new Set(s.lines.map((l) => SUBLINES[l] ?? l))].sort(byNumber);
  const same = lines.length === s.lines.length && lines.every((l) => s.lines.includes(l));
  return same ? s : { ...s, lines };
});

/** True when the timetable has a Service Day a week from `today` or later. Without one, stop lines would fall back to the city's. */
const coversWeek = (dates, today) => {
  const day = new Date(Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6) + 7)).toISOString().slice(0, 10).replaceAll('-', '');
  return Object.keys(dates).some((d) => d >= day);
};

/** stops + every stop in `linesByStop` ({ code: [lines] }) that is missing, taken from `gtfsStops` ({ code: { name, lat, lon } }). Existing stops stay untouched. */
const supplementStops = (stops, linesByStop, gtfsStops) => {
  const have = new Set(stops.map((s) => s.stopCode));
  const added = [];
  for (const [code, lines] of Object.entries(linesByStop)) {
    const g = gtfsStops[code];
    if (have.has(code) || !g) continue;
    added.push({
      stopCode: code,
      stopName: g.name,
      coordinates: [Number(g.lon.toFixed(6)), Number(g.lat.toFixed(6))],
      lines,
      qrUrl: `http://www.emtvalencia.es/QR.php?sec=est&p=${code}`,
    });
  }
  return { stops: [...stops, ...added], added };
};

/** Reads the stop timetables and the newest GTFS stops.txt, rewrites OUTPUT_FILE. */
const supplementFile = (today) => {
  const dir = path.resolve(__dirname, '../src/data/stop-timetables');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const linesByStop = stopLines(fs.readdirSync(dir).filter((n) => /^L.+\.json$/.test(n)).map(read), read('calendar.json').dates, today);
  const [head, ...rows] = fs.readFileSync(path.join(newestFeed(), 'stops.txt'), 'utf8').trim().split(/\r?\n/);
  const keys = splitCsvLine(head);
  const gtfsStops = {};
  for (const row of rows) {
    const r = Object.fromEntries(splitCsvLine(row).map((v, i) => [keys[i], v.trim()]));
    gtfsStops[r.stop_id] = { name: r.stop_name, lat: Number(r.stop_lat), lon: Number(r.stop_lon) };
  }
  const city = applyLines(JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8')), linesByStop);
  const { stops, added } = supplementStops(city, linesByStop, gtfsStops);
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(stops, null, 2), 'utf8');
  console.log(`Added ${added.length} stops missing from layer 226: ${added.map((s) => `${s.stopCode} ${s.stopName} [${s.lines}]`).join('; ')}`);
};

const fetchLayer = (today) => {
console.log(`Fetching EMT stops from ${GEOJSON_URL}...`);

https.get(GEOJSON_URL, (res) => {
  if (res.statusCode !== 200) {
    console.error(`Failed with status code: ${res.statusCode}`);
    process.exit(1);
  }

  let raw = '';
  res.setEncoding('utf8'); // a letter split between two chunks stays whole
  res.on('data', (chunk) => { raw += chunk; });
  res.on('end', () => {
    try {
      const data = JSON.parse(raw);
      if (!data.features || !Array.isArray(data.features)) {
        throw new Error('Invalid GeoJSON: missing features array');
      }

      const stops = data.features
        .filter((f) => f.geometry && Array.isArray(f.geometry.coordinates) && (!f.properties || f.properties.suprimida === 0))
        .map((f) => {
          const p = f.properties || {};
          const rawName = String(p.denominacion || '').replace(/\s*\(\d+\)\s*$/, '').trim();
          const linesStr = String(p.lineas || '');
          const lines = linesStr
            .split(/[,;\s]+/)
            .map((l) => l.trim())
            .filter(Boolean);
          const code = String(p.id_parada || f.id || '');
          const lng = Number(f.geometry.coordinates[0].toFixed(6));
          const lat = Number(f.geometry.coordinates[1].toFixed(6));

          return {
            stopCode: code,
            stopName: rawName || `Parada ${code}`,
            coordinates: [lng, lat],
            lines,
            qrUrl: p.proximas_llegadas || `http://www.emtvalencia.es/QR.php?sec=est&p=${code}`,
          };
        })
        .filter((s) => Number.isFinite(s.coordinates[0]) && Number.isFinite(s.coordinates[1]));

      fs.writeFileSync(OUTPUT_FILE, JSON.stringify(stops, null, 2), 'utf8');
      console.log(`Successfully wrote ${stops.length} real EMT bus stops to ${OUTPUT_FILE}`);
      supplementFile(today);
    } catch (err) {
      console.error('Error processing EMT GeoJSON:', err);
      process.exit(1);
    }
  });
}).on('error', (err) => {
  console.error('Network error fetching EMT stops:', err);
  process.exit(1);
});
};

if (require.main === module) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()).replaceAll('-', '');
  const { dates } = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/data/stop-timetables/calendar.json'), 'utf8'));
  if (!coversWeek(dates, today)) {
    console.error(`The stop timetables end on ${Object.keys(dates).sort().pop()}, less than a week from today. Run \`npm run build:stop-timetables\` first. ${OUTPUT_FILE} is unchanged.`);
    process.exit(1);
  }
  if (process.argv.includes('--supplement-only')) supplementFile(today);
  else fetchLayer(today);
}
module.exports = { supplementStops, stopLines, applyLines, coversWeek };
