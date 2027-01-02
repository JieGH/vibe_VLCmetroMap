// The Direct Read of MetroBus' and Renfe's notices (#574, ADR-0040): the server's own readers, run by a native app when our server
// does not answer. Loaded only then. Each source is read at most as often as the server reads it; without a whole answer, again after
// a minute.
import { metrobus } from '../../netlify/status-sources/metrobus.js';
import { renfe } from '../../netlify/status-sources/renfe.js';
import { DEFAULT_TTL_MS, asRead, together } from '../utils/networkEntry.js';

const RETRY_MS = 60_000;
const reads = new Map(); // key -> { until, entry: promise of the network's entry, or null }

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

const readSource = ({ key, read, ttlMs = DEFAULT_TTL_MS }) => {
  const last = reads.get(key);
  if (last && Date.now() < last.until) return last.entry;
  const at = Date.now();
  const mine = { until: at + ttlMs };
  let whole; // of the first request, the operator's list; Renfe's detail pages come after it
  const ask = async (url, init) => {
    const first = whole === undefined;
    if (first) whole = false;
    const res = await fetchWithin(url, init);
    if (first) whole = !res.ok || !isCut(await res.text());
    return res;
  };
  mine.entry = read(ask).then(
    (out) => together([{ at, ...asRead(out) }]),
    () => { if (!whole) mine.until = Date.now() + RETRY_MS; return null; },
  );
  reads.set(key, mine);
  return mine.entry;
};

/** Calls `put(network, entry)` for each source that can be read, as its result arrives. */
export const readNotices = (put) => {
  for (const source of [metrobus, renfe]) readSource(source).then((entry) => { if (entry) put(source.key, entry); });
};
