// Matching of terminus names between the timetable and the live feeds (audit F0).
//
// EMT: a live name is a timetable headsign when both are equal after normalising (case, accents, punctuation), or when
// src/data/emt-headsign-aliases.json lists the live spelling for that line and headsign ("C. Burjassot" for 63's "Campus de Burjassot").
// No "contains": "Torrent" is not "Torrent Avinguda" and "Est. del Nord" is not every headsign that holds it. The one exception
// is a timetable headsign no live feed was ever seen to name (`unseen`): the old "contains" rule still applies to it, but only
// when no other headsign of its line matches the name either.
// Metro: equal after normalising. A name no headsign of the Line equals may still match one by "contains", only when exactly one headsign
// of that Line (src/data/emt-headsign-aliases.json `metro`, all its headsigns) matches: "Torrent" stays apart from "Torrent Avinguda" on L1.
// Callers pass the Line: the aliases are per Line and headsign.
import data from '../../data/emt-headsign-aliases.json';

const plainName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const contains = (x, y) => Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x));

const aliased = (line, x, y) => Object.entries(data.aliases[line] ?? {})
  .some(([head, names]) => (plainName(head) === x && names.some((n) => plainName(n) === y)) || (plainName(head) === y && names.some((n) => plainName(n) === x)));
const unseenFallback = (line, x, y) => Object.entries(data.unseen[line] ?? {})
  .some(([head, rivals]) => [[x, y], [y, x]].some(([h, name]) => plainName(head) === h && contains(h, name) && !rivals.some((r) => plainName(r) === name || contains(plainName(r), name))));

const metroFallback = (line, x, y) => {
  const heads = (data.metro[line] ?? []).map(plainName);
  const unknown = [x, y].filter((n) => !heads.includes(n)); // the live spelling: it is no headsign of the Line
  const [name] = unknown;
  const hits = heads.filter((h) => name && contains(h, name));
  return hits.length === 1 && hits[0] === (name === x ? y : x);
};

/**
 * Whether two terminus names (a live one and a timetable one, in any order) are the same place on this Line.
 * @param {string} a
 * @param {string} b
 * @param {string} [line] the Line: without it only equal names match
 * @param {'bus'|'metro'} [mode]
 */
export const sameTerminus = (a, b, line, mode = 'bus') => {
  const x = plainName(a);
  const y = plainName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (line == null) return false;
  if (mode === 'metro') return metroFallback(String(line), x, y);
  return aliased(String(line), x, y) || unseenFallback(String(line), x, y);
};
