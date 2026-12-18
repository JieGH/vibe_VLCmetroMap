// Renfe stations within walking range of a [lon, lat] point (#217), nearest first, by their coordinates.
import stations from '../data/renfe/stations.json';
import { pickWalkSet, WALK_RADIUS_METRO_METRES } from './walkRadius';

// Regional-only stations (lines: []) have no Cercanias service, so they have no board and are no Destination.
export const renfeServedStations = () => stations.filter((s) => s.lines.length);

export const renfeStationsNear = (coords, radiusMetres = WALK_RADIUS_METRO_METRES) =>
  pickWalkSet(renfeServedStations(), coords, {
    getCoords: (s) => [s.lon, s.lat], getKey: (s) => s.id, radiusMetres, allowFallback: false,
  }).items.map(({ item, distance, walkMin }) => ({ ...item, distance, walkMin }));
