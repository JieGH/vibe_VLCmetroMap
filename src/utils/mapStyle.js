import { labels, noLabels } from 'protomaps-themes-base';
import { OPERATOR_BLOCK_ZOOM } from './renfeMapLayers';
const OPERATOR_BLOCK_BASEMAP_NAME = 'València Joaquín Sorolla';

/**
 * The basemap's own spelling of the train stations that are Renfe Stations of ours (tile `pois` layer, kind "station").
 * The tiles give Metro and Renfe stations the same kind and no other tag, so the list is by name: Metro's Angel Guimera stays.
 * Only the dark flavour has this layer and the train_station sprite; the light one draws no POIs at all.
 */
export const RENFE_BASEMAP_STATIONS = ['València - Estació del Nord', OPERATOR_BLOCK_BASEMAP_NAME, 'València - Sant Isidre', 'Vallada'];

/**
 * Filtered label layers for the Protomaps vector basemap.
 * Removes public libraries to minimize visual clutter while preserving parks, gardens,
 * nature reserves, and key transit/civic landmarks.
 *
 * @param {string} flavour - Protomaps theme flavour ('dark', 'white', etc.)
 * @param {string} [lang='en'] - Label language code
 * @returns {Array<object>} Style layers with libraries excluded from POIs
 */
export const buildVectorLabels = (flavour, lang = 'en') =>
  labels('protomaps', flavour, lang).flatMap((layer, _i, all) => {
    if (layer.id === 'pois' && Array.isArray(layer.filter)) {
      const cloned = JSON.parse(JSON.stringify(layer));
      // Our Renfe Station icon replaces the basemap's train icon (#281); the name stays, as does every other POI.
      cloned.layout['icon-image'] = ['case', ['in', ['coalesce', ['get', 'name'], ''], ['literal', RENFE_BASEMAP_STATIONS]], '', cloned.layout['icon-image']];
      let poi = { ...cloned, filter: ['all', layer.filter, ['!=', ['get', 'kind'], 'library']] };
      try {
        // Protomaps POIs filter structure:
        // ['all', ['in', ['get', 'kind'], ['literal', [...kinds]]], ['>=', ['zoom'], ...]]
        const kinds = cloned.filter[1]?.[2]?.[1];
        if (Array.isArray(kinds)) {
          cloned.filter[1][2][1] = kinds.filter((k) => k !== 'library');
          poi = cloned;
        }
      } catch {
        /* fallback to explicit inequality check */
      }
      // The zoom 14 tiles also hold small places (min_zoom 15: schools, Metro stations we draw ourselves); they stay off the map.
      poi.filter = [...poi.filter, ['<', ['get', 'min_zoom'], 15]];
      // Joaquin Sorolla's name is drawn by our operator block from OPERATOR_BLOCK_ZOOM on (#282), so from there a copy of the layer leaves it out.
      // Two layers with min/maxzoom switch exactly at that zoom; a zoom expression in a paint property or layout would only switch at a whole zoom.
      return [
        { ...poi, maxzoom: OPERATOR_BLOCK_ZOOM },
        { ...poi, id: 'pois-with-block', minzoom: OPERATOR_BLOCK_ZOOM, filter: ['all', poi.filter, ['!=', ['coalesce', ['get', 'name'], ''], OPERATOR_BLOCK_BASEMAP_NAME]] },
      ];
    }
    if (layer.id === 'roads_labels_minor') {
      // The grey of the big streets' names; smaller at first, because a name is drawn only where it fits its street.
      return [{
        ...layer,
        layout: { ...layer.layout, 'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10.5, 17, 12], 'text-padding': 0, 'text-max-angle': 60 },
        paint: { ...layer.paint, 'text-color': all.find((l) => l.id === 'roads_labels_major').paint['text-color'] },
      }];
    }
    return [layer];
  });

/**
 * Filtered geometry layers for the Protomaps vector basemap.
 * Excludes heavy individual building footprints to keep transit rendering lightweight.
 *
 * @param {string} flavour - Protomaps theme flavour ('dark', 'white', etc.)
 * @returns {Array<object>} Style layers with building footprints omitted
 */
export const buildVectorNoLabels = (flavour) =>
  noLabels('protomaps', flavour).filter((layer) => layer.id !== 'buildings');
