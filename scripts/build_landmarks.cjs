// Builds the address book of named places for search (ADR-0016) from OpenStreetMap via Overpass:
//   src/data/landmarks.json      named places within 1 km of a Metro station or EMT stop (or only a MetroBus stop: tagged mb) (lazy-loaded by search)
//   src/data/popular_places.json the "Popular places / streets" of the empty search panel, with OSM coordinates
// Usage: node scripts/build_landmarks.cjs [--no-fetch]  (exits 1 when a popular place or street is missing)   (--no-fetch builds from the cached raw files only;
// LANDMARKS_RAW=<dir> reads another cache, e.g. for development)
// Raw Overpass answers are cached in data/landmarks_raw/ (git-ignored); delete a file to refetch it.
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const RAW = process.env.LANDMARKS_RAW || path.join(ROOT, 'data/landmarks_raw');
const NO_FETCH = process.argv.includes('--no-fetch');
const [W, S, E, N] = require('../src/data/map_region.json').bbox;
const COVERAGE_M = 1000; // same rule as nearNetwork in src/services/geocoder.js
const DEDUPE_M = 150;
const TILE = 0.1;
const PAD = 0.0125; // a landmark within 1 km of a stop may sit just outside the tile that holds the stop
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const GAP_MS = 12000;

const CATEGORIES = ['townhall', 'museum', 'attraction', 'monument', 'church', 'sports', 'university', 'school', 'library',
  'culture', 'nightlife', 'park', 'market', 'hospital', 'courthouse', 'mall', 'beach', 'station'];

// Hand-kept aliases, attached to real OSM entries only. `match` is tested against the cleaned OSM names of an entry.
const ALIASES = [
  { match: /^ajuntament de valencia$/, add: ['Ayuntamiento de Valencia', 'City Hall', 'Ayuntamiento'] },
  { match: /^ciutat de les arts i les ciencies$/, add: ['Ciudad de las Artes y las Ciencias', 'City of Arts and Sciences'] },
  { match: /^estacio del nord$/, add: ['Estación del Norte', 'North Station'] },
  { match: /^catedral de valencia$/, add: ['Catedral', 'Cathedral', 'La Seu'] },
  { match: /^mercat central$/, add: ['Mercado Central', 'Central Market'] },
  { match: /^platja de la malva-rosa$/, add: ['Malvarrosa', 'Playa de la Malvarrosa'] },
  { match: /^mestalla$/, add: ['Estadi de Mestalla', 'Estadio de Mestalla'] },
  { match: /^oceanografic/, add: ['Oceanográfico'] },
  { match: /^bioparc/, add: ['Bioparc', 'Bioparque Valencia'] },
  { match: /ivam|institut valencia d art modern/, add: ['IVAM', 'Instituto Valenciano de Arte Moderno'] },
  { match: /campus dels tarongers$/, add: ['Campus de Tarongers', 'Tarongers'] },
  { match: /^universitat politecnica de valencia$|^campus de vera/, add: ['UPV', 'Politécnica de Valencia'] },
];

const POPULAR_PLACES = [
  // [OSM name, display name]
  ['Campus de Vera de la Universitat Politècnica de València', 'Universitat Politècnica de València (UPV)'],
  ["Jardins d'Aiora", "Jardins d'Aiora (Ayora)"],
  ['Jardí Botànic de la Universitat de València', 'Jardí Botànic (Jardín Botánico)'],
  'Ciutat de les Arts i les Ciències', 'Mercat Central', 'Catedral de València',
  'Ajuntament de València', 'Estadi de Mestalla', 'Roig Arena', 'Bioparc València', 'Estació del Nord', 'Platja de la Malva-rosa'];
// Streets are read from the cached OSM ways of the walking graph (data/walk_graph_raw, `npm run build:walk-graph`),
// not fetched. `name` matches the cleaned OSM name; only ways with a vertex within `radius` m of the anchor
// (a Metro station or an EMT stop from our own data) count, so a namesake in another town is never picked.
const POPULAR_STREETS = [
  { name: /^carrer (de )?(colon|colom)$/, anchor: ['metro', 'Colón'], radius: 1000 },
  { name: /^carrer de la pau$/, anchor: ['emt', 'Carrer de la Pau'], radius: 1000 },
  { name: /^gran via del marques del turia$/, anchor: ['emt', 'Marqués del Túria - Joaquín Costa'], radius: 1000 },
  { name: /^avinguda (de )?(vicente? )?blasco ibanez$/, anchor: ['metro', 'Facultats - Manuel Broseta'], radius: 2000 },
  { name: /^placa de(l| l) ajuntament$/, anchor: ['emt', "Plaça de l'Ajuntament - Correus"], radius: 1000 },
];

const clean = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[·'’/\\_]/g, ' ').replace(/\s+/g, ' ').trim();
const RAD = Math.PI / 180;
const metres = (a, b) => { // a, b = [lng, lat]
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  return 6371000 * Math.hypot(x, (b[1] - a[1]) * RAD);
};

// ---- Overpass -------------------------------------------------------------
let lastCall = 0;
let mirror = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, query) => new Promise((resolve, reject) => {
  const body = 'data=' + encodeURIComponent(query);
  const req = https.request(url, {
    method: 'POST',
    timeout: 240000,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'map-data-builder/1.0' },
  }, (res) => {
    let text = '';
    res.setEncoding('utf8'); // a letter split between two chunks stays whole
    res.on('data', (c) => { text += c; });
    res.on('end', () => (res.statusCode === 200 ? resolve(text) : reject(new Error(`HTTP ${res.statusCode}`))));
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', reject);
  req.end(body);
});

/** The answer as data; throws when it is not complete (a `remark` means a cut-off or timed-out run). */
const parseComplete = (text) => {
  const j = JSON.parse(text);
  if (j.remark || !Array.isArray(j.elements) || !j.osm3s) throw new Error(`incomplete answer: ${j.remark || 'no elements'}`);
  return j;
};

const fetchCached = async (file, query) => {
  const p = path.join(RAW, file);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  if (NO_FETCH) return { elements: [] };
  for (let attempt = 0; attempt < 8; attempt++) {
    await sleep(Math.max(0, lastCall + GAP_MS - Date.now()) + (attempt ? Math.min(120000, 5000 * 2 ** attempt) : 0));
    lastCall = Date.now();
    try {
      const j = parseComplete(await post(MIRRORS[mirror % MIRRORS.length], query));
      fs.mkdirSync(RAW, { recursive: true });
      fs.writeFileSync(p, JSON.stringify(j));
      console.log(`fetched ${file}: ${j.elements.length} elements`);
      return j;
    } catch (e) {
      mirror++;
      console.warn(`${file} attempt ${attempt + 1}: ${e.message}`);
    }
  }
  throw new Error(`gave up on ${file}`);
};

const tileQuery = (s, w, n, e) => `[out:json][timeout:180][bbox:${s},${w},${n},${e}];
(
nwr[name][tourism~"^(museum|gallery|attraction|aquarium|zoo|theme_park)$"];
nwr[name][historic~"^(castle|monument|city_gate|tower|fort|building)$"];
nwr[name][amenity=place_of_worship][wikidata];
nwr[name][amenity~"^(townhall|library|university|college|school|bar|pub|nightclub|theatre|cinema|arts_centre|events_venue|conference_centre|hospital|courthouse|marketplace|bus_station)$"];
nwr[name][leisure~"^(stadium|sports_centre|park|garden|nature_reserve|beach_resort)$"];
nwr[name][shop~"^(mall|department_store)$"];
nwr[name][natural=beach];
nwr[name][railway=station];
)->.a;
.a out tags center;
nwr.a[tourism~"^(zoo|aquarium)$"];
out bb;`;

// ---- Network ----------------------------------------------------------------
const gtfs = require('../src/data/gtfs_expanded.json').features.filter((f) => f.geometry.type === 'Point');
const metroStations = gtfs.map((f) => ({ name: clean(f.properties.name), c: f.geometry.coordinates }));
const network = [...metroStations.map((s) => s.c), ...require('../src/data/emt_stops.json').map((s) => s.coordinates)];
const metrobus = require('../src/data/metrobus/stops.json').map((s) => s.coordinates); // a second set: places only these reach carry mb = 1 (#207)
const near = (set) => (c) => set.some((p) => Math.abs(p[1] - c[1]) < 0.01 && metres(p, c) <= COVERAGE_M);
const nearNetwork = near(network);
const nearMetrobus = near(metrobus);

// ---- Classification ----------------------------------------------------------
const category = (t) => {
  if (t.amenity === 'townhall') return 'townhall';
  if (t.amenity === 'marketplace') return 'market'; // Mercat Central is also tagged as an attraction
  if (['museum', 'gallery'].includes(t.tourism)) return 'museum';
  if (['attraction', 'aquarium', 'zoo', 'theme_park'].includes(t.tourism)) return 'attraction';
  if (['castle', 'monument', 'city_gate', 'tower', 'fort'].includes(t.historic) || (t.historic === 'building' && t.wikidata)) return 'monument';
  if (t.amenity === 'place_of_worship') return 'church';
  if (['stadium', 'sports_centre'].includes(t.leisure)) return 'sports';
  if (['university', 'college'].includes(t.amenity)) return 'university';
  if (t.amenity === 'school') return 'school';
  if (t.amenity === 'library') return 'library';
  if (['theatre', 'cinema', 'arts_centre', 'events_venue', 'conference_centre'].includes(t.amenity)) return 'culture';
  if (['bar', 'pub', 'nightclub'].includes(t.amenity)) return 'nightlife';
  if (['park', 'garden', 'nature_reserve'].includes(t.leisure)) return 'park';
  if (t.amenity === 'hospital') return 'hospital';
  if (t.amenity === 'courthouse') return 'courthouse';
  if (['mall', 'department_store'].includes(t.shop)) return 'mall';
  if (t.natural === 'beach' || t.leisure === 'beach_resort') return 'beach';
  if (t.railway === 'station' || t.amenity === 'bus_station') return 'station';
  return null;
};

const closed = (t) => Object.keys(t).some((k) => /^(disused|abandoned|razed|was)(:|$)/.test(k)) || t.disused === 'yes' || t.abandoned === 'yes';
// Search already lists Metro stations.
const isMetroStation = (t, c) => t.railway === 'station' && (['subway', 'light_rail'].includes(t.station)
  || /metrovalencia|fgv/i.test(`${t.network || ''} ${t.operator || ''}`)
  || metroStations.some((m) => m.name === clean(t.name) && metres(m.c, c) < 300));

const keysOf = (t) => ['name:ca', 'name:es', 'name:en', 'alt_name', 'short_name', 'official_name', 'old_name']
  .flatMap((k) => (t[k] ? t[k].split(';') : [])).map((s) => s.trim()).filter(Boolean);

/** The cached ways of the walking graph with a name matching `re` and a vertex within `radius` m of `anchor`. */
const streetWays = (re, anchor, radius) => {
  const dir = path.join(ROOT, 'data/walk_graph_raw');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    for (const w of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      if (w.tags?.name && re.test(clean(w.tags.name)) && w.geometry?.some((g) => metres([g.lon, g.lat], anchor) <= radius)) out.push(w);
    }
  }
  return out;
};

// ---- Build -------------------------------------------------------------------
(async () => {
  const tiles = [];
  for (let w = W; w < E - 1e-9; w += TILE) {
    for (let s = S; s < N - 1e-9; s += TILE) {
      const t = { w, s, e: Math.min(w + TILE, E), n: Math.min(s + TILE, N) };
      if ([...network, ...metrobus].some((p) => p[0] > t.w - PAD && p[0] < t.e + PAD && p[1] > t.s - PAD && p[1] < t.n + PAD)) tiles.push(t);
    }
  }
  const elements = new Map();
  for (const t of tiles) {
    const f = (v) => v.toFixed(4);
    const j = await fetchCached(`tile_${f(t.w)}_${f(t.s)}.json`, tileQuery(f(t.s - PAD), f(t.w - PAD), f(t.n + PAD), f(t.e + PAD)));
    for (const el of j.elements) {
      const id = `${el.type}/${el.id}`;
      elements.set(id, { ...elements.get(id), ...el });
    }
  }
  if (!elements.size) throw new Error('no elements');
  // Zoo and aquarium areas: what lies inside is an enclosure or an exhibit, not a place of its own.
  const zoos = [...elements.values()].filter((e) => ['zoo', 'aquarium'].includes(e.tags?.tourism) && e.bounds);
  const insideZoo = (e, c) => zoos.some((z) => z !== e && c[0] >= z.bounds.minlon && c[0] <= z.bounds.maxlon && c[1] >= z.bounds.minlat && c[1] <= z.bounds.maxlat);

  const raw = [];
  for (const e of elements.values()) {
    const t = e.tags;
    if (!t?.name || t.name.length < 2 || closed(t)) continue;
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    if (lat === undefined) continue;
    const c = [lon, lat];
    const cat = category(t);
    if (!cat || (cat === 'station' && isMetroStation(t, c))) continue;
    if (t.tourism === 'attraction' && (t.attraction === 'animal' || t.zoo || insideZoo(e, c))) continue;
    const mb = !nearNetwork(c);
    if (mb && !nearMetrobus(c)) continue;
    raw.push({ name: t.name, c, cat, keys: keysOf(t), w: Boolean(t.wikidata), mb });
  }

  // Same name within 150 m is one place (a node and its building way, or one site in two categories): the more important entry stays.
  // MetroBus-only places go last and never merge into a Metro/EMT place, so the flag-off file stays as it was.
  raw.sort((a, b) => a.mb - b.mb || b.w - a.w || CATEGORIES.indexOf(a.cat) - CATEGORIES.indexOf(b.cat) || a.name.localeCompare(b.name));
  const places = [];
  for (const r of raw) {
    const twin = places.find((p) => clean(p.name) === clean(r.name) && metres(p.c, r.c) <= DEDUPE_M);
    if (twin) { if (!twin.mb && r.mb) continue; twin.keys.push(...r.keys); }
    else places.push(r);
  }

  for (const a of ALIASES) {
    const hit = places.find((p) => [p.name, ...p.keys].some((n) => a.match.test(clean(n))));
    if (hit) { hit.keys.push(...a.add); hit.w = true; } else console.warn(`alias target not found: ${a.match}`);
  }

  // Row: [name, lng, lat, category index, important (wikidata or curated), search keys?, mb?] (mb = 1: only a MetroBus stop is within 1 km)
  const items = places.map((p) => {
    const seen = new Set([clean(p.name)]);
    const keys = p.keys.filter((k) => !seen.has(clean(k)) && seen.add(clean(k)));
    const row = [p.name, +p.c[0].toFixed(5), +p.c[1].toFixed(5), CATEGORIES.indexOf(p.cat), p.w ? 1 : 0];
    return p.mb ? [...row, keys, 1] : keys.length ? [...row, keys] : row;
  }).sort((a, b) => b[4] - a[4] || a[0].localeCompare(b[0]));
  // The Metro/EMT rows stay exactly as in the file already built (a refetch can drift, and flag-off search must not change);
  // only MetroBus-only rows (mb = 1) are new. A new one is dropped when a kept place of the same name lies within 150 m.
  const file = path.join(ROOT, 'src/data/landmarks.json');
  if (fs.existsSync(file)) {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')).items.filter((r) => r[6] !== 1);
    const added = items.filter((r) => r[6] === 1 && !kept.some((k) => clean(k[0]) === clean(r[0]) && metres([k[1], k[2]], [r[1], r[2]]) <= DEDUPE_M));
    items.splice(0, items.length, ...[...kept, ...added].sort((a, b) => b[4] - a[4] || a[0].localeCompare(b[0])));
  }
  const out = JSON.stringify({ categories: CATEGORIES, items });
  fs.writeFileSync(path.join(ROOT, 'src/data/landmarks.json'), out + '\n');
  const perCat = Object.fromEntries(CATEGORIES.map((c, i) => [c, items.filter((r) => r[3] === i).length]));
  console.log(`landmarks: ${items.length}`, perCat, `raw ${out.length} B, gzip ${require('zlib').gzipSync(out).length} B`);

  // ---- Popular places and streets (coordinates are OSM's) ----
  const popular = { places: [], streets: [] };
  for (const entry of POPULAR_PLACES) {
    if (entry.station) { popular.places.push(entry); continue; }
    const [name, label] = [].concat(entry);
    const p = places.find((x) => [x.name, ...x.keys].some((k) => clean(k) === clean(name)))
      || places.find((x) => clean(x.name).startsWith(`${clean(name)} `)); // OSM can have a longer name
    if (p) popular.places.push({ name: label || p.name, coordinates: p.c.map((v) => +v.toFixed(5)) });
    else console.warn(`popular place not found in OSM data: ${name}`);
  }
  const emt = require('../src/data/emt_stops.json');
  for (const st of POPULAR_STREETS) {
    const [kind, anchorName] = st.anchor;
    const anchor = kind === 'metro' ? metroStations.find((m) => m.name === clean(anchorName))?.c : emt.find((x) => x.stopName === anchorName)?.coordinates;
    const ways = anchor ? streetWays(st.name, anchor, st.radius) : [];
    if (!ways.length) { console.warn(`popular street not found near ${anchorName}: ${st.name}`); continue; }
    // The vertex nearest to the middle of all those ways: a point that lies on a street itself.
    const pts = ways.flatMap((w) => w.geometry.map((g) => [g.lon, g.lat]));
    const mean = [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / pts.length);
    const mid = pts.reduce((a, b) => (metres(b, mean) < metres(a, mean) ? b : a));
    const names = {};
    for (const w of ways) names[w.tags.name] = (names[w.tags.name] || 0) + 1;
    popular.streets.push({ name: Object.entries(names).sort((a, b) => b[1] - a[1])[0][0], coordinates: mid.map((v) => +v.toFixed(5)) });
  }
  console.log(`popular: ${popular.places.length} places, ${popular.streets.length} streets`);
  if (popular.places.length !== POPULAR_PLACES.length || popular.streets.length !== POPULAR_STREETS.length) {
    throw new Error('popular places or streets are missing: popular_places.json not written');
  }
  fs.writeFileSync(path.join(ROOT, 'src/data/popular_places.json'), JSON.stringify(popular, null, 2) + '\n');
})().catch((e) => { console.error(e.message); process.exit(1); });
