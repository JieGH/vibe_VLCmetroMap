import { METROBUS, isMetrobus } from '../services/journeyPlanner/legMode';

const withoutMetrobusLines = ({ metrobusLines, ...stop }) => stop; // eslint-disable-line no-unused-vars

/**
 * Feeders for one network's tab (#235). 'emt' keeps EMT stops (a Shared Stop loses its MetroBus lines);
 * 'metrobus' keeps MetroBus-only stops and turns a Shared Stop into a MetroBus stop. Anything else: unchanged.
 */
export const feedersForNetwork = (feeders, network) => {
  if (network === 'emt') {
    return feeders.filter((s) => !isMetrobus(s.network)).map((s) => (s.metrobusLines ? withoutMetrobusLines(s) : s));
  }
  if (network === 'metrobus') {
    return feeders
      .filter((s) => isMetrobus(s.network) || s.metrobusLines?.length)
      .map((s) => (isMetrobus(s.network) ? s : { ...withoutMetrobusLines(s), network: METROBUS, lines: s.metrobusLines }));
  }
  return feeders;
};
