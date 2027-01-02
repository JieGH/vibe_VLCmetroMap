// The Direct Read of MetroBus' and Renfe's notices (#574, ADR-0040): the server's own readers, run by a native app when our server
// does not answer. Loaded only then. Each source is read at most as often as the server reads it (keptReads).
import { metrobus } from '../../netlify/status-sources/metrobus.js';
import { renfe } from '../../netlify/status-sources/renfe.js';
import { DEFAULT_TTL_MS, asRead, together } from '../utils/networkEntry.js';
import { keptReads } from './serverAnswer.js';

const readOnce = keptReads();

const isCut = (text) => {
  const t = text.trim();
  return !t || (t.startsWith('{') && !t.endsWith('}')) || (/^<(!doctype|html)/i.test(t) && !/<\/html>/i.test(t));
};

// With CapacitorHttp aborting does not end the wait, so the reader's time limit ends it here, the body included.
const fetchWithin = (url, init) => Promise.race([
  fetch(url, init).then(async (res) => {
    const body = await res.text();
    return { ok: res.ok, status: res.status, text: async () => body };
  }),
  new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('timeout')))),
]);

// The network's entry, or null when it cannot be had.
const readSource = ({ key, read, ttlMs = DEFAULT_TTL_MS }) => readOnce(key, ttlMs, async (answered) => {
  const at = Date.now();
  let asked = false; // the first request is the operator's list; Renfe's detail pages come after it
  let stopped = false;
  const ask = async (url, init) => {
    // No request starts while the app is hidden. The reader takes that for a failed page, so the whole read is given up below.
    if (document.visibilityState === 'hidden') { stopped = true; throw new Error('hidden'); }
    const list = !asked;
    asked = true;
    const res = await fetchWithin(url, init);
    if (list) answered(!res.ok || !isCut(await res.text()));
    return res;
  };
  const out = await read(ask);
  if (stopped) {
    answered(false); // not to be kept for the interval
    throw new Error('hidden');
  }
  return together([{ at, ...asRead(out) }]);
}).catch(() => null);

/** Calls `put(network, entry)` for each source that can be read, as its result arrives. */
export const readNotices = (put) => {
  for (const source of [metrobus, renfe]) readSource(source).then((entry) => { if (entry) put(source.key, entry); });
};
