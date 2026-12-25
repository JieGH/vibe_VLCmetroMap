// Keeps the bus stop markers across map moves and effect reruns (#360): only what differs is added, replaced or removed.
// Identity is network + stop code. A marker is replaced when its stop data, selection or language differs.

export const stopKey = (s) => `${s.network ?? ''}|${String(s.stopCode || s.code || '')}`;
const signature = (s, selected, lang) =>
  JSON.stringify([s.network, s.stopName || s.name, s.coordinates, s.lines, s.metrobusLines, selected, lang]);

const drop = (entry) => { try { entry.marker.remove(); } catch { /* already removed */ } };

/**
 * @param {Map<string, {marker, sig: string, stop: object}>} kept the markers on the map, changed in place
 * @param {{stop: object, selected: boolean}[]} wanted in stacking order
 * @param {{lang: string, create: (stop, selected) => object, place?: (marker, before) => void}} o
 *   `place(marker, before)` runs for every marker that has a next one, last to first; it moves an element in front of the next wanted
 *   marker's only when it is not there yet, so overlapping badges keep stacking as the list says.
 */
export function syncStopMarkers(kept, wanted, { lang, create, place }) {
  const keys = new Set(wanted.map(({ stop }) => stopKey(stop)));
  for (const [k, entry] of kept) if (!keys.has(k)) { drop(entry); kept.delete(k); }
  let next = null;
  for (let i = wanted.length - 1; i >= 0; i--) {
    const { stop, selected } = wanted[i];
    const k = stopKey(stop);
    const sig = signature(stop, selected, lang);
    let entry = kept.get(k);
    if (entry && entry.sig === sig) entry.stop = stop;
    else {
      if (entry) drop(entry);
      kept.delete(k); // if create throws, no removed marker stays behind
      entry = { stop, sig, marker: create(stop, selected) };
      kept.set(k, entry);
    }
    if (next && place) place(entry.marker, next);
    next = entry.marker;
  }
}

export function clearStopMarkers(kept) {
  kept.forEach(drop);
  kept.clear();
}
