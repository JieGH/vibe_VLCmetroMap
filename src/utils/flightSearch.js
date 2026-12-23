// The Flight Board's search (#305): one text against a flight's numbers (also its codeshares), its city in every language and the airline.
import { cleanSearchText } from './fuzzySearch';
import { airportNames } from './airportNames';

// Letters and digits only, so "ib 5867" finds IB5867, "5867" finds it as a part and a query of only punctuation is empty.
// "ll" counts as "l" on both sides: the Valencian "Compostel·la" is typed "compostella" or "compostela", "Brussel·les" "brusseles" or "brusselles".
const squash = (s) => cleanSearchText(s).replace(/[^\p{L}\p{N}]/gu, '').replace(/l{2,}/g, 'l');

/** False for a query of spaces or punctuation only: it matches everything, so it is no search. */
export const searchActive = (query) => squash(query) !== '';

export const flightMatches = (f, query) => {
  const q = squash(query);
  if (!q) return true;
  return [f.no, ...(f.also ?? []), ...airportNames(f.iata, f.city), f.airline].some((s) => s && squash(s).includes(q));
};
