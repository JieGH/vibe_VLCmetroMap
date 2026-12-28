// The text match of the board searches (#305, #473): the Flight Board and the train boards.
import { cleanSearchText, twinName } from './fuzzySearch';
import { adifBadge } from './adifOperator';

// Letters and digits only, so "ib 5867" finds IB5867, "5867" finds it as a part and a query of only punctuation is empty.
// "ll" counts as "l" on both sides: the Valencian "Compostel·la" is typed "compostella" or "compostela", "Brussel·les" "brusseles" or "brusselles".
const squash = (s) => cleanSearchText(s).replace(/[^\p{L}\p{N}]/gu, '').replace(/l{2,}/g, 'l');

/** False for a query of spaces or punctuation only: it matches everything, so it is no search. */
export const searchActive = (query) => squash(query) !== '';

export const textMatches = (query, texts) => {
  const q = squash(query);
  return !q || texts.some((s) => s && squash(s).includes(q));
};

/** A row of a train board: any of its numbers, the place it shows, its line, product or operator. */
export const trainMatches = (r, query) => {
  const places = [r.destination, r.shortName].filter(Boolean);
  return textMatches(query, [
    r.number, ...(r.numbers ?? []), r.technicalNumber,
    ...places, ...places.map(twinName), // the Spanish and Valencian names the app knows (fuzzySearch.js)
    r.line, r.product && adifBadge(r).text, r.company ?? 'Renfe', // a Cercanías row names no operator
  ]);
};
