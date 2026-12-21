// Fetches real EMT Valencia bus stops from the official Valencia Open Data Geoportal
// and writes them to src/data/emt_stops.json.
//
// Source: Geoportal del Ayuntamiento de València - OpenData Tráfico layer 226 (Paradas de autobús EMT)
// URL: https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/226/query?where=1=1&outFields=*&f=geojson
//
// Layer 226 lacks some stops the EMT GTFS timetables serve (#251). supplementStops adds
// them from the newest GTFS stops.txt, with `lines` from the stop-timetable patterns.
//
// Usage: node scripts/fetch_emt_stops.cjs [--supplement-only]   (the flag skips the fetch)

const https = require('https');
const fs = require('fs');
const path = require('path');
const { newestFeed, splitCsvLine } = require('./build_stop_timetables.cjs');

const GEOJSON_URL = 'https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/226/query?where=1=1&outFields=*&f=geojson';
const OUTPUT_FILE = path.resolve(__dirname, '../src/data/emt_stops.json');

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

/** Reads the stop-timetable patterns and the newest GTFS stops.txt, rewrites OUTPUT_FILE. */
const supplementFile = () => {
  const dir = path.resolve(__dirname, '../src/data/stop-timetables');
  const linesByStop = {};
  for (const f of fs.readdirSync(dir).filter((n) => /^L.+\.json$/.test(n))) {
    const { line, patterns } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const p of patterns) for (const code of p.s.split(' ')) {
      const l = (linesByStop[code] ||= []);
      if (!l.includes(line)) l.push(line);
    }
  }
  const [head, ...rows] = fs.readFileSync(path.join(newestFeed(), 'stops.txt'), 'utf8').trim().split(/\r?\n/);
  const keys = splitCsvLine(head);
  const gtfsStops = {};
  for (const row of rows) {
    const r = Object.fromEntries(splitCsvLine(row).map((v, i) => [keys[i], v.trim()]));
    gtfsStops[r.stop_id] = { name: r.stop_name, lat: Number(r.stop_lat), lon: Number(r.stop_lon) };
  }
  const { stops, added } = supplementStops(JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8')), linesByStop, gtfsStops);
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(stops, null, 2), 'utf8');
  console.log(`Added ${added.length} stops missing from layer 226: ${added.map((s) => `${s.stopCode} ${s.stopName} [${s.lines}]`).join('; ')}`);
};

const fetchLayer = () => {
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
      supplementFile();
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
  if (process.argv.includes('--supplement-only')) supplementFile();
  else fetchLayer();
}
module.exports = { supplementStops };
