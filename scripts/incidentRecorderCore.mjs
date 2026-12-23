// Pure decision of the incident recorder (#297): what to do with one answer of FGV's `incidencias` feed. No network, no disk.
export const EMPTY = '{"incidencias":[],"incidencias_translations":[]}';

/** The text two answers are compared by: spacing does not count. */
export const normalise = (body) => JSON.stringify(body);

/**
 * `last` is the normalised text of the last saved answer of this language (null = nothing saved yet).
 * Returns { save, text, body, odd }: `odd` is set when the answer is not the feed's shape (the caller keeps its raw text and logs it).
 */
export function decide(last, raw) {
  let body;
  try { body = JSON.parse(raw); } catch { return { save: false, odd: 'not JSON' }; }
  if (!body || !Array.isArray(body.incidencias)) return { save: false, odd: 'no incidencias list' };
  const text = normalise(body);
  // At the start the empty answer is not worth saving; after an incident it is (that is how the incident ends).
  return { save: last === null ? text !== EMPTY : text !== last, text, body };
}
