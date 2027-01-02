// The Direct Read of Metrovalencia's, EMT's, MetroBus', Renfe's and the airport's notices (#574, #575, #580, #582, ADR-0040): the server's own readers, run by a native app when our server
// does not answer. Loaded only then. Each source is read at most as often as the server reads it (keptReads).
import { emtIn } from '../../netlify/status-sources/emt.js';
import { metrobus } from '../../netlify/status-sources/metrobus.js';
import { renfe } from '../../netlify/status-sources/renfe.js';
import { metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage } from '../../netlify/status-sources/metrovalencia.js';
import { airportNotices } from '../../netlify/status-sources/airport.js';
import { isCut } from '../../netlify/status-sources/text.js';
import { isFlightBoardOff } from './flightBoardOff';
import { DEFAULT_TTL_MS, asRead, together } from '../utils/networkEntry.js';
import { STALE_MS } from '../utils/operatorNotices.js';
import { keptReads } from './serverAnswer.js';

const readOnce = keptReads();
const lastGood = new Map(); // key -> the source's last whole read, which stands in for a failed one where a network has several sources

// With CapacitorHttp aborting does not end the wait, so the reader's time limit ends it here, the body included.
const fetchWithin = (url, init) => Promise.race([
  fetch(url, init).then(async (res) => {
    const body = await res.text();
    return { ok: res.ok, status: res.status, text: async () => body };
  }),
  new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('timeout')))),
]);

// One source's part of its network's entry. Rejects when it cannot be had.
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
  const part = { at, ...asRead(out), ...(network === 'airport' && { partial: true }) };
  lastGood.set(key, part);
  return part;
});

// One network's entry and the time of its newest part, once all its sources have answered or failed. Null when none could be read now,
// or the app was hidden before every request had started. A last read from before `since`, our server's last answer, stands in for nothing.
const readNetwork = async (sources, since) => {
  const reads = await Promise.allSettled(sources.map(readSource));
  if (reads.some((r) => r.reason?.message === 'hidden') || reads.every((r) => r.status === 'rejected')) return null;
  const parts = reads.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    const last = lastGood.get(sources[i].key);
    return last && last.at >= since && Date.now() - last.at < STALE_MS ? last : null;
  });
  return { entry: together(parts), newest: Math.max(...parts.filter(Boolean).map((p) => p.at)) };
};

/** Calls `put(network, entry, newest)` for each network that can be read, as its result arrives. Aena is asked nothing while the Flight Board is off. */
export const readNotices = (put, since) => {
  for (const sources of [[metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage], [metrobus], [renfe], [airportNotices]]) {
    const network = sources[0].network ?? sources[0].key;
    if (network === 'airport' && isFlightBoardOff()) continue;
    readNetwork(sources, since).then((read) => { if (read) put(network, read.entry, read.newest); });
  }
};

/** EMT's, asked for apart: only while its tab is on screen (#582). `language` is the app's; the page exists in Valencian and Spanish. */
export const readEmtNotices = async (language, put, since) => {
  const read = await readNetwork([emtIn(language === 'ca' ? 'ca' : 'es')], since);
  if (read) put('emt', read.entry, read.newest);
};
