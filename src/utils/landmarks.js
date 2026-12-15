// Named places for search (ADR-0016): the OSM landmark file is loaded on demand, keys are normalised once.
import { useEffect, useState } from 'react';
import { cleanSearchText, fuzzyScore } from './fuzzySearch';
import { metrobusRouteOn } from './metrobusRouteSwitch';

export const MIN_LANDMARK_CHARS = 2;
// Every query word present, or better; the weak subsequence match would flood results with bars.
const MIN_SCORE = 400;

// Row: [name, lng, lat, category, important, alts?, mb?]; mb = 1 marks a place within 1 km of only a MetroBus stop (#207).
export const prepareLandmarks = ({ categories, items }) => (metrobusRouteOn() ? items : items.filter((r) => r[6] !== 1)).map(([name, lng, lat, cat, important, alts = []]) => ({
  name,
  coordinates: [lng, lat],
  category: categories[cat],
  important: important === 1,
  keys: [name, ...alts].map(cleanSearchText),
}));

let loading = null;
/** Resolves to the prepared places; an unavailable file resolves to [] so search keeps working. */
export const loadLandmarks = () => loading ??= import('../data/landmarks.json')
  .then((m) => prepareLandmarks(m.default), () => { loading = null; return []; });

export const useLandmarks = (active) => {
  const [index, setIndex] = useState([]);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    loadLandmarks().then((i) => { if (live) setIndex(i); });
    return () => { live = false; };
  }, [active]);
  return index;
};

/**
 * Best matches first: score, then important places (wikidata or curated), then the shorter name.
 * @returns {{ place: {kind:'pin', name:string, coordinates:[number,number]}, category: string }[]}
 */
export const searchLandmarks = (index, query, cap) => {
  const q = cleanSearchText(query);
  if (q.length < MIN_LANDMARK_CHARS) return [];
  const hits = [];
  for (const e of index) {
    let best = 0;
    for (const k of e.keys) {
      const s = fuzzyScore(k, q);
      if (s !== null && s > best) best = s;
    }
    if (best >= MIN_SCORE) hits.push({ e, best });
  }
  hits.sort((a, b) => b.best - a.best || b.e.important - a.e.important || a.e.name.length - b.e.name.length);
  return hits.slice(0, cap).map(({ e }) => ({ place: { kind: 'pin', name: e.name, coordinates: e.coordinates }, category: e.category }));
};
