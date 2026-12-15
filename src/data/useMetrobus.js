// MetroBus stops and lines for the components that list them (#199). Loaded lazily after the first paint
// and once per session; `null` until they arrive, so callers fall back to EMT alone.
import { useEffect, useState } from 'react';
import { getMetrobusStops, getMetrobusLines, getSharedStops, splitMetrobusStops } from './metrobusData';

let loading = null;
const load = () => {
  loading ||= Promise.all([getMetrobusStops(), getSharedStops(), getMetrobusLines()])
    .then(([stops, shared, lines]) => ({ split: splitMetrobusStops(stops, shared), lines }))
    .catch((err) => { loading = null; throw err; }); // a failed load is retried on the next mount
  return loading;
};

/** @returns {{ split: object, lines: object[] } | null} */
export const useMetrobus = (enabled = true) => {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    load().then((d) => { if (live) setData(d); }).catch((err) => console.warn('MetroBus data failed to load', err));
    return () => { live = false; };
  }, [enabled]);
  return data;
};
