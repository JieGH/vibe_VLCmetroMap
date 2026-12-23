import { useEffect, useRef } from 'react';
import { reportUsage } from './telemetry';

// How long a query stays empty, with every source answered, before it counts as a search without results (not a key press).
const SETTLE_MS = 1500;

/**
 * An Unmet Need (ADR-0029) for a search field: once per search, never with the text. `state` is 'results' (something to
 * show), 'empty' (every source answered and found nothing) or 'waiting' (a source is pending, failed or not loaded: not a
 * finding). Typing on after an empty result is the same search; it ends when the field is cleared or a result shows.
 */
export function useNoResultsReport(query, state) {
  const reported = useRef(false);
  useEffect(() => {
    if (!query || state === 'results') reported.current = false;
    if (state !== 'empty' || reported.current) return undefined;
    const timer = setTimeout(() => { reported.current = true; reportUsage('unmet_need', { need: 'no_results' }); }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query, state]);
}
