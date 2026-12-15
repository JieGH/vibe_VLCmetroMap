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

/** Resolves { calendar, lines } for the given Line ids. Unknown lines are skipped. */
export const loadStationTimetable = async (lineIds) => {
  const wanted = lineIds
    .map((id) => lineLoaders[`../data/station-timetables/L${id}.json`] && [id, lineLoaders[`../data/station-timetables/L${id}.json`]])
    .filter(Boolean);
  const [calendar, ...lines] = await Promise.all([
    once('calendar', loadCalendar),
    ...wanted.map(([id, load]) => once(`L${id}`, load)),
  ]);
  return { calendar, lines };
};

// EMT bus stops (#166): same shape, own data folder (scripts/build_stop_timetables.cjs).
const stopLineLoaders = import.meta.glob('../data/stop-timetables/L*.json');
const loadStopCalendar = () => import('../data/stop-timetables/calendar.json');

/** Resolves { calendar, lines } for the given EMT line ids. Unknown lines are skipped. */
export const loadStopTimetable = async (lineIds) => {
  const wanted = lineIds
    .map((id) => stopLineLoaders[`../data/stop-timetables/L${id}.json`] && [id, stopLineLoaders[`../data/stop-timetables/L${id}.json`]])
    .filter(Boolean);
  const [calendar, ...lines] = await Promise.all([
    once('stop:calendar', loadStopCalendar),
    ...wanted.map(([id, load]) => once(`stop:L${id}`, load)),
  ]);
  return { calendar, lines };
};

// MetroBus (#204): same shape, own folder (scripts/build_metrobus_timetables.cjs). Keyed by the snapshot's line short name.
const metrobusLineLoaders = import.meta.glob('../data/metrobus-timetables/L*.json');
const loadMetrobusCalendar = () => import('../data/metrobus-timetables/calendar.json');

/** Resolves { calendar, lines } for the given MetroBus short names. Unknown lines are skipped. */
export const loadMetrobusTimetable = async (lineIds) => {
  const wanted = lineIds
    .map((id) => metrobusLineLoaders[`../data/metrobus-timetables/L${id}.json`] && [id, metrobusLineLoaders[`../data/metrobus-timetables/L${id}.json`]])
    .filter(Boolean);
  const [calendar, ...lines] = await Promise.all([
    once('metrobus:calendar', loadMetrobusCalendar),
    ...wanted.map(([id, load]) => once(`metrobus:L${id}`, load)),
  ]);
  return { calendar, lines };
};
