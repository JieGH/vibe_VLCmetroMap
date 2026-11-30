import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import landmarks from './landmarks.json';
import popular from './popular_places.json';
import region from './map_region.json';
import gtfs from './gtfs_expanded.json';
import emt from './emt_stops.json';
import { getDistance } from '../utils/geoUtils';
import { COMMON_STOPS, COMMON_STOP_NAMES, resolveCommonStops } from '../utils/commonStops';

const [w, s, e, n] = region.bbox;
const inRegion = ([lng, lat]) => lng >= w && lng <= e && lat >= s && lat <= n;

describe('landmarks.json', () => {
  it('is a sane, compact OSM extract', () => {
    expect(landmarks.items.length).toBeGreaterThan(500);
    expect(landmarks.items.every(([name, lng, lat, cat]) => name && inRegion([lng, lat]) && landmarks.categories[cat])).toBe(true);
    expect(fs.statSync(new URL('./landmarks.json', import.meta.url)).size).toBeLessThan(1_000_000);
  });
});

describe('popular suggestions', () => {
  it('resolves the ten most used stations of 2025 and three hand-picked ones', () => {
    expect(COMMON_STOP_NAMES).toHaveLength(13);
    expect(COMMON_STOPS.map((f) => f.properties.name)).toEqual(COMMON_STOP_NAMES);
  });

  it('has thirteen places and five streets with coordinates inside the network region', () => {
    expect(popular.places).toHaveLength(13);
    expect(popular.places.slice(0, 3).map((x) => x.name)).toEqual(['Universitat Politècnica de València (UPV)', "Jardins d'Aiora (Ayora)", 'Ayora (Metro)']);
    expect(resolveCommonStops(popular.places.flatMap((x) => (x.station ? [x.station] : [])))).toHaveLength(1);
    expect(popular.streets).toHaveLength(5);
    expect([...popular.places, ...popular.streets].every((p) => p.name && inRegion(p.coordinates))).toBe(true);
  });

  const metro = (name) => gtfs.features.find((f) => f.properties.name === name).geometry.coordinates;
  const stop = (name) => emt.find((x) => x.stopName === name).coordinates;
  const at = (list, name) => list.find((p) => p.name === name).coordinates;

  it('puts the streets near their anchor stop (2 km for Blasco Ibáñez)', () => {
    const near = (name, anchor, m) => expect(getDistance(at(popular.streets, name), anchor)).toBeLessThan(m);
    near('Carrer de Colón', metro('Colón'), 1000);
    near('Carrer de la Pau', stop('Carrer de la Pau'), 1000);
    near('Gran Via del Marqués del Túria', stop('Marqués del Túria - Joaquín Costa'), 1000);
    near('Avinguda de Blasco Ibáñez', metro('Facultats - Manuel Broseta'), 2000);
    near("Plaça de l'Ajuntament", stop("Plaça de l'Ajuntament - Correus"), 1000);
  });

  it('puts the places in the city', () => {
    expect(popular.places.map((x) => x.name)).not.toContain('Oceanogràfic de València'); // replaced by the Botanical Garden
    expect(getDistance(at(popular.places, 'Jardí Botànic (Jardín Botánico)'), stop('Ferran el Catòlic (imparell) - Jardí Botànic'))).toBeLessThan(300);
    expect(getDistance(at(popular.places, 'Ajuntament de València'), stop("Plaça de l'Ajuntament - Correus"))).toBeLessThan(300);
    expect(getDistance(at(popular.places, 'València - Estació del Nord'), metro('Xàtiva'))).toBeLessThan(300);
    expect(getDistance(at(popular.places, 'Universitat Politècnica de València (UPV)'), metro('Universitat Politècnica'))).toBeLessThan(900);
  });
});
