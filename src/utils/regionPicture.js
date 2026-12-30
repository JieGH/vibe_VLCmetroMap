// The Region Picture (#511, ADR-0034): a rough picture of the whole region under the street map, seen until the tiles are there.
import dark from '../assets/region-dark.webp';
import light from '../assets/region-light.webp';
import { bbox } from '../../scripts/basemap_pin.json';
import { mapPictureOn } from './mapPictureSwitch';

export const REGION_PICTURE_ID = 'region-picture'; // scripts/bench.mjs looks for this id

const [west, south, east, north] = bbox.split(',').map(Number);

/**
 * Puts the picture of `theme` under the tiles, competing with nothing: it is fetched once the map in view has finished
 * drawing (its next `idle`) and added at the first movement after that. Added at once, its arrival would draw the map
 * again, although nothing on it changes, and Map Complete would come later.
 * `current()` says whether the map and its style are still the ones asked for. Returns a function that drops the wait.
 */
export function addRegionPicture(map, theme, current) {
  if (!mapPictureOn() || navigator.connection?.saveData) return () => {};
  const url = theme === 'dark' ? dark : light;
  const firstTiles = () => map.getLayersOrder().find((id) => map.getLayer(id).source === 'protomaps'); // none on the online fallback map
  const wanted = () => current() && !map.getSource(REGION_PICTURE_ID) && firstTiles();
  let dropped = false;
  const add = () => {
    if (!wanted()) return;
    map.addSource(REGION_PICTURE_ID, { type: 'image', url, coordinates: [[west, north], [east, north], [east, south], [west, south]] });
    map.addLayer({ id: REGION_PICTURE_ID, type: 'raster', source: REGION_PICTURE_ID, maxzoom: 14, paint: { 'raster-fade-duration': 0 } }, firstTiles());
  };
  const load = async () => {
    if (!wanted()) return;
    // Read to the end, so it is in the browser's cache when the source asks for it. A failure is silent: the map works without.
    const there = await fetch(url).then(async (r) => { await r.blob(); return r.ok; }).catch(() => false);
    if (dropped || !there) return;
    if (map.isMoving()) add(); else map.once('movestart', add);
  };
  map.once('idle', load);
  return () => { dropped = true; map.off('idle', load); map.off('movestart', add); };
}
