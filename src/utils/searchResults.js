// What the search bar finds for a query and what picking a result hands on (#137, #138), kept apart from the
// component so the same objects a map tap passes can be tested without a browser. Accent-insensitive fuzzy match.
import { searchFuzzy, normalizeAccents } from './fuzzySearch';

/** A stop code is a search key too; results are capped so a short query does not list hundreds. */
export const MAX_BUS_STOP_RESULTS = 8;

/**
 * @param {{ query: string, lines: object[], busLines: object[], stations: object[], busStops: object[] }} sources
 * @returns {{ filteredLines: object[], filteredBusLines: object[], filteredStations: object[], filteredBusStops: object[] }}
 */
export const buildSearchResults = ({ query, lines, busLines, stations, busStops }) => {
  const q = query.trim();
  const filteredLines = q
    ? searchFuzzy(lines, query, l => `${l.properties.name} Line ${l.properties.line} Linia ${l.properties.line} L${l.properties.line}`)
    : [];
  const filteredBusLines = q
    ? searchFuzzy(busLines, query, b => `${b.id} ${b.name} Bus ${b.id} ${b.network === 'metrobus' ? 'MetroBus' : 'EMT'} ${b.id} Linia ${b.id} L${b.id}`)
    : [];
  const filteredStations = q ? searchFuzzy(stations, query, st => st.properties.name) : [];
  const filteredBusStops = q
    ? searchFuzzy(busStops, query, s => `${s.stopCode} ${s.stopName}`).slice(0, MAX_BUS_STOP_RESULTS)
    : [];

  return { filteredLines, filteredBusLines, filteredStations, filteredBusStops };
};

/**
 * Hands a picked result to the handler for its type, unchanged: the very object a map tap passes.
 * A type with no handler does nothing (it is never mistaken for another type).
 */
export const selectResult = (item, handlers) => handlers[item.type]?.(item.data);

const NUMBER_QUERY = /^(?:l|line|linea|linia|bus)?\s*\d+[a-z]?$/;
const TEXT_ORDER = ['station', 'renfe', 'place', 'address', 'line', 'busLine', 'busStop'];
const NUMBER_ORDER = ['line', 'busLine', 'busStop', 'station', 'renfe', 'place', 'address'];

/** True for a line or stop number: "5", "l5", "line 5", "linia 9", "bus 95", "99b". */
export const isNumberQuery = (query) => NUMBER_QUERY.test(normalizeAccents(query).trim());

/** The one order the groups are listed in (and keyboard navigation walks): numbers first for a number, else stations first. */
export const groupOrder = (query) => (isNumberQuery(query) ? NUMBER_ORDER : TEXT_ORDER);
