// Renfe stations within walking range of a [lon, lat] point (#217), nearest first, by their coordinates.
import stations from '../data/renfe/stations.json';
import { pickWalkSet, WALK_RADIUS_METRO_METRES } from './walkRadius';

export const renfeStationsNear = (coords, radiusMetres = WALK_RADIUS_METRO_METRES) =>
  pickWalkSet(stations, coords, {
    getCoords: (s) => [s.lon, s.lat], getKey: (s) => s.id, radiusMetres, allowFallback: false,
  }).items.map(({ item, distance, walkMin }) => ({ ...item, distance, walkMin }));
