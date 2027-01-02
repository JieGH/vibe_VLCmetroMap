// The one rule for "our server did not answer" (ADR-0040 decision 2): no connection or certificate error, a timeout, a 5xx, or an
// answer that is not ours, such as someone else's page. Only then may a native app read an operator itself.

/** `run(signal)`, given up after `ms`. With CapacitorHttp aborting does not end the wait, so the wait is ended here too. */
export const withinTime = async (ms, run) => {
  // Not AbortSignal.timeout: older WebViews lack it.
  const ctl = new AbortController();
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, ms); });
  try { return await Promise.race([run(ctl.signal), late]); } finally { clearTimeout(timer); }
};

/** Our server's answer to `url` as { ok, text }, or null when it did not answer. `isOurs(text)` knows our answers. */
export const askServer = (url, { timeoutMs, isOurs }) => withinTime(timeoutMs, async (signal) => {
  const res = await fetch(url, { signal });
  if (res.status >= 500) return null;
  const text = await res.text();
  return isOurs(text) ? { ok: res.ok, text } : null;
}).catch(() => null);
