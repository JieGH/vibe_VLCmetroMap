import { describe, it, expect, vi } from 'vitest';
import gtfsData from '../data/gtfs_expanded.json';
import metroData from '../data/metro_lines.json';
import { getRealBusLines, getAllBusStops } from '../data/emtData';
import { buildSearchResults, selectResult, MAX_BUS_STOP_RESULTS, isNumberQuery, groupOrder } from './searchResults';

const sources = {
  lines: metroData.features.filter(f => f.geometry.type === 'LineString'),
  busLines: getRealBusLines(),
  stations: gtfsData.features.filter(f => f.geometry.type === 'Point'),
  busStops: getAllBusStops(),
};
const search = (query) => buildSearchResults({ query, ...sources });

describe('search results (#137, #138)', () => {
  it('finds Colón as a station, accent-insensitively, and hands on the feed feature itself', () => {
    const item = { type: 'station', data: search('Colon').filteredStations.find(st => st.properties.name === 'Colón') };
    expect(item.data).toBeTruthy();
    const onStation = vi.fn();
    selectResult(item, { station: onStation });
    expect(onStation).toHaveBeenCalledTimes(1);
    expect(onStation.mock.calls[0][0]).toBe(sources.stations.find(s => s.properties.name === 'Colón'));
  });

  it('finds a bus stop by code and by name, and hands on the object the stop markers use', () => {
    const target = sources.busStops.find(s => s.stopCode === '1044');
    for (const query of ['1044', 'Poliesportiu de Burjassot']) {
      expect(search(query).filteredBusStops, query).toContain(target);
    }
    const onStop = vi.fn();
    selectResult({ type: 'busStop', data: target }, { busStop: onStop });
    expect(onStop).toHaveBeenCalledWith(target);
  });

  it('caps bus stop results', () => {
    expect(search('a').filteredBusStops.length).toBeLessThanOrEqual(MAX_BUS_STOP_RESULTS);
  });

  it('finds a line as "L5", "l5" and "5", and a bus line as "l9"', () => {
    for (const q of ['L5', 'l5', '5']) {
      expect(search(q).filteredLines.map(l => l.properties.line), q).toContain('5');
    }
    expect(search('l9').filteredBusLines.some(b => b.id === '9')).toBe(true);
  });

  it('finds the bus line 95 first for "95"', () => {
    expect(search('95').filteredBusLines[0].id).toBe('95');
  });

  it('colon and torrent put the station first, and no bus line without "colon" in its name', () => {
    expect(search('colon').filteredStations[0].properties.name).toBe('Colón');
    expect(search('torrent').filteredStations[0].properties.name).toMatch(/^Torrent/);
    for (const b of search('colon').filteredBusLines) {
      expect(`${b.id} ${b.name}`.toLowerCase().replace(/ó/g, 'o')).toContain('colon');
    }
  });

  it('finds the Metro stations by their Spanish and English names', () => {
    expect(search('plaza españa').filteredStations.map(st => st.properties.name)).toContain('Pl. Espanya');
    expect(search('aeropuerto').filteredStations.map(st => st.properties.name)).toContain('Aeroport');
  });

  it('finds Benimaclet by a typo with dropped letters, and does not let a long text match nearly anything', () => {
    expect(search('benmaclet').filteredStations[0].properties.name).toBe('Benimaclet');
    expect(search('cln').filteredBusLines).toEqual([]);
  });

  it('numbers are line and stop numbers, words are not', () => {
    for (const q of ['5', 'l5', 'L5', 'line 5', 'linea 9', 'línia 9', 'bus 95', '99b', ' 95 ']) expect(isNumberQuery(q), q).toBe(true);
    for (const q of ['colon', 'l', 'plaza 9', '9 de octubre', '']) expect(isNumberQuery(q), q).toBe(false);
  });

  it('lists stations before lines for a word, and lines before stations for a number', () => {
    expect(groupOrder('colon')).toEqual(['station', 'renfe', 'place', 'address', 'line', 'busLine', 'busStop']);
    expect(groupOrder('l5')).toEqual(['line', 'busLine', 'busStop', 'station', 'renfe', 'place', 'address']);
  });

  it('returns nothing for an empty query, and never mistakes an unknown type for a line', () => {
    expect(search('  ').filteredStations).toEqual([]);
    const onLine = vi.fn();
    selectResult({ type: 'mystery', data: {} }, { line: onLine });
    expect(onLine).not.toHaveBeenCalled();
  });
});
