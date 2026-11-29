// The popular stations of the empty search panel. They are FGV's ten most used stations of 2025, in order of use
// (metrovalencia.es, "Las 10 estaciones más utilizadas ... en 2025", 6 Feb 2026), plus three hand-picked ones:
// Machado (third place), Alameda and Aeroport (at the end).
// Names match gtfs_expanded.json exactly.
import gtfsData from '../data/gtfs_expanded.json';

export const COMMON_STOP_NAMES = [
  'Xàtiva',
  'Colón',
  'Machado',
  'Àngel Guimerà',
  'Pl. Espanya',
  'Benimaclet',
  'Mislata',
  'Av. del Cid',
  'Túria',
  'Facultats - Manuel Broseta',
  'Nou d\'Octubre',
  'Alameda',
  'Aeroport',
];

/** The station Point features for `names`, in order; names with no match are skipped. */
export const resolveCommonStops = (names = COMMON_STOP_NAMES, features = gtfsData.features) => {
  const points = features.filter((f) => f.geometry?.type === 'Point');
  return names
    .map((name) => points.find((f) => f.properties?.name === name))
    .filter(Boolean);
};

export const COMMON_STOPS = resolveCommonStops();
