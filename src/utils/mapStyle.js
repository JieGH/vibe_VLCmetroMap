import { labelsWithCustomTheme, namedTheme, noLabelsWithCustomTheme } from 'protomaps-themes-base';
import { OPERATOR_BLOCK_ZOOM } from './renfeMapLayers';
const OPERATOR_BLOCK_BASEMAP_NAME = 'València Joaquín Sorolla';

// The flavour colours of #456 and #537: parks, water and names reach the contrast the test asks for. Keys are the library's Theme keys.
const group = (keys, colour) => Object.fromEntries(keys.split(' ').map((k) => [k, colour]));
const LIGHT_LAND = '#e2e6eb'; // the Map Ground (ADR-0035)
export const OVERRIDES = {
  white: {
    earth: LIGHT_LAND,
    ...group('park_a park_b wood_a wood_b scrub_a scrub_b zoo', '#b2d3ae'),
    water: '#a5cce3',
    ...group('beach sand', '#f3e8c4'),
    hospital: '#f7e9e9',
    school: '#f3efe4',
    // The land colour: the library's near-white areas are white blocks on the grey land, and a lighter industrial fill hid the white streets.
    ...group('industrial aerodrome military glacier pier', LIGHT_LAND),
    ...group('highway major link minor_a bridges_highway bridges_major bridges_link', '#ffffff'),
    ...group('minor_b minor_service other bridges_minor bridges_other pedestrian', '#eceff3'), // pedestrian squares are walked on like small streets
    railway: '#b5b9be',
    ...group('roads_label_major roads_label_minor', '#62666c'),
    subplace_label: '#5f6368',
    city_label: '#3c4043',
    ...group('ocean_label waterway_label', '#436b83'),
  },
  dark: {
    earth: '#1a1c20',
    ...group('park_a park_b wood_a wood_b scrub_a scrub_b zoo', '#1f3b2a'),
    water: '#1d3a50',
    ...group('beach sand', '#3a3628'),
    ...group('highway major link minor_a bridges_highway bridges_major bridges_link', '#46494d'),
    ...group('minor_b minor_service other bridges_minor bridges_other', '#3a3c40'),
    railway: '#5a5d63',
    ...group('roads_label_major roads_label_minor', '#a0a4aa'),
    subplace_label: '#a8acb2',
    city_label: '#d0d3d8',
    ...group('ocean_label waterway_label', '#8fb4cc'),
  },
};
const themeOf = (flavour) => {
  const base = namedTheme(flavour);
  const over = OVERRIDES[flavour] ?? {};
  // The white flavour has no places, so it takes the light ones. The library's blue for station names is 3.00:1 on the dark ground and its light green for park names 3.79:1 on the grey one; only those colours change.
  const pois = flavour === 'white' ? { ...namedTheme('light').pois, green: '#1d7545' } : flavour === 'dark' ? { ...base.pois, lapis: '#7c9bf2' } : base.pois;
  // Seen where tiles are not ready yet; the library's dark one is lighter than the land and flashed on a zoom-out (#509).
  return { ...base, ...over, background: over.earth ?? base.earth, pois };
};

// Protomaps' basemap flavours. 'white' is the base of the light theme (its ground
// is the grey Map Ground from OVERRIDES); 'dark' rather than 'black' for the other, because 'black'
// paints earth #141414 under roads #333333 and the structure of the city simply
// does not survive that little contrast — it reads as an empty screen with
// Lines floating on it. The light theme keeps the 'white' colours but takes the 'light' sprite sheet,
// because 'white' has no place icons (park, station, ...).
/** Theme -> Protomaps flavour, for the map and for the Region Pictures made from it (scripts/make_region_picture.mjs). */
export const THEME_FLAVOURS = { dark: 'dark', light: 'white' };

/** The icon sheet of each flavour. 'white' has no place icons, so the light theme takes the 'light' sheet. */
export const SPRITE_SHEETS = { dark: 'dark', white: 'light' };

/**
 * The basemap's own spelling of the train stations that are Renfe Stations of ours (tile `pois` layer, kind "station").
 * The tiles give Metro and Renfe stations the same kind and no other tag, so the list is by name: Metro's Angel Guimera stays.
 * Both flavours have this layer and the train_station sprite (the light theme takes the places and the sprite sheet of the library's light flavour).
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
  labelsWithCustomTheme('protomaps', themeOf(flavour), lang).flatMap((layer, _i, all) => {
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
  noLabelsWithCustomTheme('protomaps', themeOf(flavour)).filter((layer) => layer.id !== 'buildings');
