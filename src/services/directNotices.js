// The Direct Read of MetroBus', Renfe's and the airport's notices (#574, #575, ADR-0040): the server's own readers, run by a native app when our server
// does not answer. Loaded only then. Each source is read at most as often as the server reads it (keptReads).
import { metrobus } from '../../netlify/status-sources/metrobus.js';
import { renfe } from '../../netlify/status-sources/renfe.js';
import { airportNotices } from '../../netlify/status-sources/airport.js';
import { isCut } from '../../netlify/status-sources/text.js';
import { isFlightBoardOff } from './flightBoardOff';
import { DEFAULT_TTL_MS, asRead, together } from '../utils/networkEntry.js';
import { keptReads } from './serverAnswer.js';

const readOnce = keptReads();

// With CapacitorHttp aborting does not end the wait, so the reader's time limit ends it here, the body included.
const fetchWithin = (url, init) => Promise.race([
  fetch(url, init).then(async (res) => {
    const body = await res.text();
    return { ok: res.ok, status: res.status, text: async () => body };
  }),
  new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('timeout')))),
]);

// The network's entry, or null when it cannot be had.
const readSource = ({ key, network = key, read, ttlMs = DEFAULT_TTL_MS }) => readOnce(key, ttlMs, async (answered) => {
  const at = Date.now();
  let stopped = false;
  const ask = async (url, init) => {
    // No request starts while the app is hidden. The reader takes that for a failed page, so the whole read is given up below.
    if (document.visibilityState === 'hidden') { stopped = true; throw new Error('hidden'); }
    const res = await fetchWithin(url, init);
    // A cut page is no page. Any whole answer of the source, also a refusal, counts for its interval: Aena's three pages are asked at once.
    if (res.ok && isCut(await res.text())) throw new Error('cut');
    answered(true);
    return res;
  };
  const out = await read(ask);
  if (stopped) {
    answered(false); // not to be kept for the interval
    throw new Error('hidden');
  }
  // The airport's flight count needs the Flight Board, so its entry here is always a partial one (ADR-0040 decision 9).
  return together([{ at, ...asRead(out), ...(network === 'airport' && { partial: true }) }]);
}).catch(() => null);

/** Calls `put(network, entry)` for each source that can be read, as its result arrives. Aena is asked nothing while the Flight Board is off. */
export const readNotices = (put) => {
  for (const source of [metrobus, renfe, airportNotices]) {
    const network = source.network ?? source.key;
    if (network === 'airport' && isFlightBoardOff()) continue;
    readSource(source).then((entry) => { if (entry) put(network, entry); });
  }
};
