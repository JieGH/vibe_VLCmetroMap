// The Flight Board's search (#305): one text against a flight's numbers (also its codeshares), its city in every language and the airline.
import { cleanSearchText } from './fuzzySearch';
import { airportNames } from './airportNames';

// No spaces at all, so "ib 5867" finds IB5867 and "5867" finds it as a part.
const squash = (s) => cleanSearchText(s).replace(/\s+/g, '');

export const flightMatches = (f, query) => {
  const q = squash(query);
  if (!q) return true;
  return [f.no, ...(f.also ?? []), ...airportNames(f.iata, f.city), f.airline].some((s) => s && squash(s).includes(q));
};
