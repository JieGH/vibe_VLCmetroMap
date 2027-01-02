// The one rule for "our server did not answer" (ADR-0040 decision 2): no connection or certificate error, a timeout, a 5xx, or an
// answer that is not ours, such as someone else's page. Only then may a native app read an operator itself.
import { isAndroid } from '../utils/platform';

const HEADERS_MS = 12_000; // our server may itself wait 10 s for the operator

/** `run(signal, arrived)`, given up after `ms`, or after `headersMs` if `arrived()` was not called by then. With CapacitorHttp aborting does not end the wait, so the wait is ended here too. */
export const withinTime = async (ms, run, headersMs) => {
  // Not AbortSignal.timeout: older WebViews lack it.
  const ctl = new AbortController();
  let timer;
  let first;
  const late = new Promise((_, reject) => {
    const giveUp = () => { ctl.abort(); reject(new Error('timeout')); };
    timer = setTimeout(giveUp, ms);
    if (headersMs) first = setTimeout(giveUp, headersMs);
  });
  try { return await Promise.race([run(ctl.signal, () => clearTimeout(first)), late]); } finally { clearTimeout(timer); clearTimeout(first); }
};

/**
 * Our server's answer to `url` as { ok, text }, or null when it did not answer. `isOurs(text)` knows our answers. Android also gives
 * up when no headers came in 12 s: only there does fetch resolve at the headers, on iOS it resolves with the whole body.
 */
export const askServer = (url, { timeoutMs, isOurs }) => withinTime(timeoutMs, async (signal, arrived) => {
  const res = await fetch(url, { signal });
  arrived();
  if (res.status >= 500) return null;
  const text = await res.text();
  return isOurs(text) ? { ok: res.ok, text } : null;
}, isAndroid() && HEADERS_MS).catch(() => null);

const DIRECT_RETRY_MS = 60_000;

/**
 * The kept Direct Reads of one kind (ADR-0040 decision 8): one read per `key` in `ttlMs`, shared while it runs. `run(answered)` gives
 * the read's promise and calls `answered(true)` once a whole answer came; a read that fails without one may be made again after a minute.
 */
export const keptReads = () => {
  const reads = new Map(); // key -> { until, value: promise }
  return (key, ttlMs, run) => {
    const last = reads.get(key);
    if (last && Date.now() < last.until) return last.value;
    const read = { until: Date.now() + ttlMs };
    let whole = false;
    read.value = run((is) => { whole = is; });
    read.value.catch(() => { if (!whole) read.until = Date.now() + DIRECT_RETRY_MS; });
    reads.set(key, read);
    return read.value;
  };
};
