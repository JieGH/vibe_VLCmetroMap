// Loads the generated Station Timetable data on demand, so it stays out of the
// main bundle: each Line is its own chunk, fetched only when a Timetable tab opens.
const lineLoaders = import.meta.glob('../data/station-timetables/L*.json');
const loadCalendar = () => import('../data/station-timetables/calendar.json');

const cache = new Map();
const once = (key, load) => {
  if (!cache.has(key)) {
    cache.set(key, load().then((m) => m.default, (err) => { cache.delete(key); throw err; }));
  }
  return cache.get(key);
};

// One loader per data folder: lineLoaders is that folder's import.meta.glob, prefix keeps the cache keys apart.
const makeLoader = (dir, lineLoaders, loadCalendar, prefix) => async (lineIds) => {
  const wanted = lineIds
    .map((id) => lineLoaders[`${dir}/L${id}.json`] && [id, lineLoaders[`${dir}/L${id}.json`]])
    .filter(Boolean);
  const [calendar, ...lines] = await Promise.all([
    once(`${prefix}calendar`, loadCalendar),
    ...wanted.map(([id, load]) => once(`${prefix}L${id}`, load)),
  ]);
  return { calendar, lines };
};

/** Resolves { calendar, lines } for the given Line ids. Unknown lines are skipped. */
export const loadStationTimetable = makeLoader('../data/station-timetables', lineLoaders, loadCalendar, '');

// EMT bus stops (#166): same shape, own data folder (scripts/build_stop_timetables.cjs).
export const loadStopTimetable = makeLoader(
  '../data/stop-timetables', import.meta.glob('../data/stop-timetables/L*.json'), () => import('../data/stop-timetables/calendar.json'), 'stop:',
);

// MetroBus (#204): same shape, own folder (scripts/build_metrobus_timetables.cjs). Keyed by the snapshot's line short name.
export const loadMetrobusTimetable = makeLoader(
  '../data/metrobus-timetables', import.meta.glob('../data/metrobus-timetables/L*.json'), () => import('../data/metrobus-timetables/calendar.json'), 'metrobus:',
);

// Renfe Cercanias (#216): same shape, own folder (scripts/build_renfe_timetables.cjs). Line ids are C1, C2, ...
export const loadRenfeTimetable = makeLoader(
  '../data/renfe', import.meta.glob('../data/renfe/LC*.json'), () => import('../data/renfe/calendar.json'), 'renfe:',
);

// Long-distance trains of Nord and Joaquín Sorolla (#463): one file, fetched only when one of the two boards asks.
export const loadRenfeLongDistance = () => once('renfe:avld', () => import('../data/renfe/avld.json'));
