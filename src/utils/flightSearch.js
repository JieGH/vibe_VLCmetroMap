// The Flight Board's search (#305): one text against a flight's numbers (also its codeshares), its city in every language and the airline.
import { textMatches } from './boardSearch';
import { airportNames } from './airportNames';

export { searchActive } from './boardSearch';

export const flightMatches = (f, query) => textMatches(query, [f.no, ...(f.also ?? []), ...airportNames(f.iata, f.city), f.airline]);
