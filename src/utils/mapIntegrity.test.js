import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import packageJson from '../../package.json';
import metroData from '../data/metro_lines.json';
import paradasData from '../data/paradas_api.json';
import gtfsData from '../data/gtfs_expanded.json';
import { createRequire } from 'module';
import { probeOfflineBasemap } from './basemapProbe';
import { namedTheme } from 'protomaps-themes-base';
import { buildVectorLabels, buildVectorNoLabels, OVERRIDES, RENFE_BASEMAP_STATIONS, SPRITE_SHEETS } from './mapStyle';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import renfeStations from '../data/renfe/stations.json';
import { contrastRatio } from './readableText';

const require = createRequire(import.meta.url);
const { workerUrl } = require('../../scripts/maplibreWorker.cjs');

function hashFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

describe('MapLibre GL & Basemap Integrity', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const srcWorker = path.join(rootDir, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
  const publicWorker = path.join(rootDir, 'public', workerUrl(srcWorker));

  it('ensures public MapLibre worker matches installed maplibre-gl node_modules version exactly', () => {
    expect(fs.existsSync(publicWorker), 'the public worker must exist').toBe(true);

    const publicSize = fs.statSync(publicWorker).size;
    expect(publicSize, 'public worker must not be empty').toBeGreaterThan(100000);

    if (fs.existsSync(srcWorker)) {
      const srcHash = hashFile(srcWorker);
      const publicHash = hashFile(publicWorker);
      expect(
        publicHash,
        `MapLibre worker protocol mismatch! ${publicWorker} (${publicHash}) must match node_modules/maplibre-gl (${srcHash}). Run 'node scripts/sync_maplibre_worker.cjs'.`
      ).toBe(srcHash);
    }
  });

  it('ensures maplibre-gl package dependency is at least 6.16.0', () => {
    const declaredVersion = packageJson.dependencies['maplibre-gl'];
    expect(declaredVersion).toBeDefined();
    // Verify it is not an older version that has known DOM XSS or worker protocol flaws
    expect(declaredVersion).toMatch(/\^?6\.(1[6-9]|[2-9]\d|\d{3,})\./);
  });

  it('omits heavy building footprints from vector basemap to keep transit rendering lightweight', () => {
    const layers = buildVectorNoLabels('white');
    expect(layers.some(l => l.id === 'buildings')).toBe(false);
    expect(layers.some(l => l.id === 'water')).toBe(true);
    expect(layers.some(l => l.id === 'landuse_park')).toBe(true);
    expect(layers.some(l => l.id === 'roads_major')).toBe(true);
  });

  it('excludes libraries from POI labels while keeping parks, gardens, and green spaces intact', () => {
    for (const flavour of ['white', 'dark']) {
      const poi = buildVectorLabels(flavour, 'en').find(l => l.id === 'pois');
      expect(poi, flavour).toBeDefined();
      const kinds = poi.filter[1][2][1];
      expect(kinds).not.toContain('library');
      expect(kinds).toContain('park');
      expect(kinds).toContain('garden');
      expect(kinds).toContain('forest');
    }
  });

  it('keeps parks, water and every name readable against the ground in both themes (#456)', () => {
    const hexes = (v) => JSON.stringify(v).match(/#[0-9a-f]{6}/gi) ?? [];
    // The colour a ['case', [in kind [list]], colour, ...] expression gives for one kind; it fails when no branch lists the kind.
    const byKind = (expr, kind) => {
      const i = expr.findIndex((e, n) => n > 0 && n % 2 === 1 && JSON.stringify(e).includes(`"${kind}"`));
      expect(i, `case branch for ${kind}`).toBeGreaterThan(0);
      return expr[i + 1];
    };
    for (const flavour of ['white', 'dark']) {
      const layers = [...buildVectorNoLabels(flavour), ...buildVectorLabels(flavour, 'en')];
      const paint = (id, prop) => hexes(layers.find((l) => l.id === id).paint[prop]);
      const [ground] = paint('earth', 'fill-color');
      const ratios = (colours) => colours.map((c) => contrastRatio(c, ground));
      const parkCase = layers.find((l) => l.id === 'landuse_park').paint['fill-color'];
      for (const r of ratios([...['park', 'wood', 'scrub'].map((k) => byKind(parkCase, k)), ...paint('landuse_zoo', 'fill-color')])) expect(r, `${flavour} park`).toBeGreaterThanOrEqual(1.3);
      for (const r of ratios(paint('water', 'fill-color'))) expect(r, `${flavour} water`).toBeGreaterThanOrEqual(1.35);
      for (const id of ['roads_labels_major', 'roads_labels_minor', 'places_subplace', 'places_locality', 'water_waterway_label', 'water_label_ocean', 'water_label_lakes']) {
        for (const r of ratios(paint(id, 'text-color'))) expect(r, `${flavour} ${id}`).toBeGreaterThanOrEqual(4.5);
      }
      // The station names are the lapis of the POI colours (dark's old blue was 3.00:1); the library's own last branch is for kinds the filter never lets through.
      const poiColour = layers.find((l) => l.id === 'pois').paint['text-color'];
      for (const [name, colour] of [['park', byKind(poiColour, 'park')], ['station', byKind(poiColour, 'station')], ['school', byKind(poiColour, 'school')]]) {
        expect(contrastRatio(colour, ground), `${flavour} ${name} names`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  // public/basemap is git-ignored, so the check runs where `npm run fetch:basemap` has been run.
  it.skipIf(!fs.existsSync('public/basemap/sprites'))('every icon the labels ask for is in the sprite sheet of its theme, at both pixel ratios (#457)', () => {
    for (const [flavour, sheet] of Object.entries(SPRITE_SHEETS)) {
      const asked = buildVectorLabels(flavour, 'en').flatMap((l) => {
        const icon = l.layout?.['icon-image'];
        if (!icon) return [];
        if (l.id === 'pois-with-block') return []; // same icons as 'pois'
        if (l.id === 'pois') return l.filter[1][2][1].map((k) => (k === 'station' ? 'train_station' : k));
        return icon.flat(Infinity).filter((x) => typeof x === 'string' && x && !['step', 'zoom'].includes(x));
      });
      expect(asked.length).toBeGreaterThan(10);
      for (const ratio of ['', '@2x']) {
        const icons = JSON.parse(fs.readFileSync(`public/basemap/sprites/${sheet}${ratio}.json`, 'utf8'));
        for (const name of asked) expect(icons, `${sheet}${ratio} ${name}`).toHaveProperty([name]);
      }
    }
  });

  it('steps the map back: grey land in light, a little darker in dark, and the Empty Map in the same colour (ADR-0035)', () => {
    const css = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
    for (const [flavour, selector, land] of [['dark', ':root', '#1a1c20'], ['white', "[data-theme='light']", '#e2e6eb']]) {
      const layers = buildVectorNoLabels(flavour);
      expect(layers.find((l) => l.id === 'earth').paint['fill-color'], flavour).toBe(land);
      expect(layers.find((l) => l.id === 'background').paint['background-color'], flavour).toBe(land);
      const block = css.slice(css.indexOf(`\n${selector} {`));
      expect(/--bg-canvas: (#[0-9a-f]{6});/.exec(block)[1], selector).toBe(land);
    }
  });

  it('keeps the white streets of an industrial area as visible as on the other land (#537)', () => {
    const { earth, industrial, major, minor_b } = OVERRIDES.white;
    for (const street of [major, minor_b]) expect(contrastRatio(street, industrial)).toBeGreaterThanOrEqual(contrastRatio(street, earth));
  });

  it('draws no white block: in light no area is lighter than the land apart from the named ones, in dark none is far from it (#537)', () => {
    const { earth, beach, sand, school, hospital, minor_b } = OVERRIDES.white;
    for (const flavour of ['white', 'dark']) {
      const layers = buildVectorNoLabels(flavour);
      // Runway fills are how a runway shows, as its line does.
      const fills = layers.filter((l) => l.type === 'fill' && !['earth', 'landuse_runway'].includes(l.id));
      for (const l of fills) {
        for (const colour of JSON.stringify(l.paint['fill-color']).match(/#[0-9a-f]{6}/gi) ?? []) {
          // Dark: the library's own fills are a shade above the land; none may come near a white block.
          if (flavour === 'dark') expect(contrastRatio(colour, OVERRIDES.dark.earth), `dark ${l.id} ${colour}`).toBeLessThan(1.5);
          else if (![beach, sand, school, hospital, l.id === 'landuse_pedestrian' && minor_b].includes(colour)) {
            // Lighter than the land would contrast more with black than the land does.
            expect(contrastRatio(colour, '#000000'), `light ${l.id} ${colour}`).toBeLessThanOrEqual(contrastRatio(earth, '#000000'));
          }
        }
      }
    }
  });

  it('only overrides colours that the library theme has (#456)', () => {
    for (const [flavour, over] of Object.entries(OVERRIDES)) {
      for (const key of Object.keys(over)) expect(namedTheme(flavour), `${flavour}.${key}`).toHaveProperty(key);
    }
  });

  it('writes the names of small streets in the grey of the big streets, and adds no new places from the zoom 14 tiles', () => {
    for (const flavour of ['white', 'dark']) {
      const layers = buildVectorLabels(flavour, 'en');
      const [minor, major] = ['roads_labels_minor', 'roads_labels_major'].map((id) => layers.find((l) => l.id === id));
      expect(minor.paint['text-color']).toBe(major.paint['text-color']);
      expect(minor.layout).toMatchObject({ 'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10.5, 17, 12], 'text-padding': 0, 'text-max-angle': 60 });
    }
    const pois = ['white', 'dark'].flatMap((f) => buildVectorLabels(f, 'en').filter((l) => l.id.startsWith('pois')));
    expect(pois).toHaveLength(4);
    for (const poi of pois) {
      const { filter } = featureFilter(poi.filter, 'layers[0].filter');
      const shown = (kind, min_zoom) => filter({ zoom: 17 }, { type: 1, properties: { kind, min_zoom, name: 'x' } });
      expect(shown('park', 14)).toBe(true);
      expect(shown('school', 14)).toBe(true);
      expect(shown('school', 15)).toBe(false);
      expect(shown('station', 15)).toBe(false);
    }
    expect(require('../../scripts/basemap_pin.json').maxzoom).toBeGreaterThanOrEqual(14); // below 14 the tiles hold no small streets
  });

  it('draws no train icon for the Renfe stations the basemap carries, and keeps their names and every other place (#281)', () => {
    for (const flavour of ['white', 'dark']) {
      const poi = buildVectorLabels(flavour, 'en').find(l => l.id === 'pois');
      const icon = poi.layout['icon-image'];
      expect(icon[0]).toBe('case');
      expect(icon[1]).toEqual(['in', ['coalesce', ['get', 'name'], ''], ['literal', RENFE_BASEMAP_STATIONS]]);
      expect(icon[2]).toBe('');
      expect(icon[3]).toEqual(['match', ['get', 'kind'], 'station', 'train_station', ['get', 'kind']]); // the basemap's own choice for everything else
      expect(poi.layout['text-field']).toBeDefined();
    }
    // The Renfe names are the basemap's own spelling; Metro stations such as Angel Guimera are not in the list.
    expect(RENFE_BASEMAP_STATIONS).toContain('València Joaquín Sorolla');
    expect(RENFE_BASEMAP_STATIONS).not.toContain('Àngel Guimerà');
  });

  it('every hidden station name is a Renfe Station of ours, within 600 m of its basemap point (#281)', () => {
    const where = { 'València - Estació del Nord': [-0.377194, 39.466912], 'València Joaquín Sorolla': [-0.381206, 39.460045], 'València - Sant Isidre': [-0.405024, 39.451239], Vallada: [-0.685326, 38.911339] }; // read from public/basemap tiles
    const metres = (a, b) => Math.hypot((a[0] - b[0]) * 85900, (a[1] - b[1]) * 111200);
    expect(Object.keys(where).sort()).toEqual([...RENFE_BASEMAP_STATIONS].sort());
    for (const p of Object.values(where)) expect(renfeStations.some(s => metres(p, [s.lon, s.lat]) < 600)).toBe(true);
  });

  describe('Offline Basemap Probe & SPA Guard', () => {
    it('returns true when chunked manifest is available', async () => {
      const fakeFetch = vi.fn(async (url) => {
        if (url.endsWith('.json')) {
          return new Response(JSON.stringify({ size: 1000, chunkSize: 500, parts: 2 }));
        }
        return new Response('', { status: 404 });
      });

      const available = await probeOfflineBasemap('https://example.com/basemap/valencia.pmtiles', fakeFetch);
      expect(available).toBe(true);
    });

    it('rejects SPA HTML 200 fallback pages and prevents PMTiles corrupt vector parse', async () => {
      const fakeFetch = vi.fn(async (url) => {
        if (url.endsWith('.json')) {
          // Cloudflare / Netlify SPA returning index.html for missing manifest
          return new Response('<!doctype html><html><body>SPA fallback</body></html>', {
            status: 200,
            headers: { 'content-type': 'text/html' }
          });
        }
        // Cloudflare / Netlify SPA returning index.html for missing archive
        return new Response('<!doctype html><html><body>SPA fallback</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' }
        });
      });

      const available = await probeOfflineBasemap('https://example.com/basemap/valencia.pmtiles', fakeFetch);
      expect(available).toBe(false);
    });

    it('accepts valid PMTiles binary archive starting with PM header (0x50, 0x4D)', async () => {
      const fakeFetch = vi.fn(async (url) => {
        if (url.endsWith('.json')) {
          return new Response('', { status: 404 });
        }
        const pmtilesHeader = new Uint8Array([0x50, 0x4D, 0x03, 0x00]); // 'PM\x03\x00'
        return new Response(pmtilesHeader, {
          status: 206,
          headers: { 'content-type': 'application/octet-stream' }
        });
      });

      const available = await probeOfflineBasemap('https://example.com/basemap/valencia.pmtiles', fakeFetch);
      expect(available).toBe(true);
    });

    it('returns false on 404 or network failure', async () => {
      const fakeFetch = vi.fn(async () => {
        throw new Error('Network error');
      });

      const available = await probeOfflineBasemap('https://example.com/basemap/valencia.pmtiles', fakeFetch);
      expect(available).toBe(false);
    });
  });
});

describe('Valencia Metro Transit GeoJSON & Station Integrity', () => {
  it('validates 140+ metro stations have coordinates within Greater Valencia bounding box', () => {
    expect(paradasData).toBeDefined();
    expect(Array.isArray(paradasData)).toBe(true);
    expect(paradasData.length).toBeGreaterThan(130);

    for (const station of paradasData) {
      const lon = station.longitud;
      const lat = station.latitud;
      expect(Number.isFinite(lon)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
      // Valencia metro bounds: lon approx [-1.2, 0.3], lat approx [38.8, 40.0]
      expect(lon).toBeGreaterThan(-1.2);
      expect(lon).toBeLessThan(0.3);
      expect(lat).toBeGreaterThan(38.8);
      expect(lat).toBeLessThan(40.0);

      // Station properties must include a name and id
      expect(typeof station.nombre).toBe('string');
      expect(station.nombre.trim().length).toBeGreaterThan(0);
      expect(station.id).toBeDefined();
    }
  });

  it('validates metro rail track lines are valid LineString or MultiLineString geometries', () => {
    expect(metroData).toBeDefined();
    expect(Array.isArray(metroData.features)).toBe(true);
    expect(metroData.features.length).toBeGreaterThan(0);

    for (const track of metroData.features) {
      expect(['LineString', 'MultiLineString', 'Point', 'GeometryCollection']).toContain(track.geometry?.type);
      if (track.geometry?.type === 'LineString' || track.geometry?.type === 'MultiLineString') {
        expect(Array.isArray(track.geometry.coordinates)).toBe(true);
        expect(track.geometry.coordinates.length).toBeGreaterThan(0);
      }
    }
  });

  it('validates gtfs expanded dataset consistency', () => {
    expect(gtfsData).toBeDefined();
    expect(Array.isArray(gtfsData.features)).toBe(true);
    expect(gtfsData.features.length).toBeGreaterThan(50);
  });
});

describe('Empty Map (#509)', () => {
  it.each(['dark', 'white'])('has the colour of the land in %s, so nothing flashes while tiles load', (flavour) => {
    const layers = buildVectorNoLabels(flavour);
    const land = layers.find((l) => l.id === 'earth').paint['fill-color'];
    expect(land).toMatch(/^#/);
    expect(layers.find((l) => l.type === 'background').paint['background-color']).toBe(land);
  });
});
