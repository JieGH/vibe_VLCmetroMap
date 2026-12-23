// The shared engine under /api/service-status and /api/flights: each source is read at most every `ttlMs` for all visitors together.
// A source's state is {good: last good read with its time, tried: when a read was last claimed, busy: that read has not
// finished}. It lives in `caches.default` where there is one (Cloudflare isolates share no memory) and always in memory too.
// A read is claimed by writing `tried` before it starts, so other requests serve the last good answer and never await a promise
// that belongs to another request (that fails them all with error 1101 when its request ends early). A request with no
// good answer does not wait for a claim that is still running: it reads for itself, so a cold start gives no visitor No data.
//
// `run()` gives an object, stored as the good read next to its time `at`. `settle(oldGood or null, newGood)` may turn a read that
// succeeded into the good read to keep (flights use it to hold back answers of a lagging server, and keep their history in it). Returns the usable good read, or null.
export const createClaimedReader = ({ name, now, cache, staleMs, timeoutMs }) => {
  const memory = new Map();
  const url = (key) => `https://${name}.invalid/${key}`;

  async function save(key, entry) {
    memory.set(key, entry);
    // The entry must outlive staleMs, the time its good read may still be served.
    const headers = { 'Cache-Control': `max-age=${2 * staleMs / 1000}` };
    try { await cache?.put(url(key), new Response(JSON.stringify(entry), { headers })); } catch { /* memory still has it */ }
  }

  return async ({ key, run, ttlMs, settle }, ctx) => {
    const shared = await cache?.match(url(key)).then(r => r?.json()).catch(() => null);
    let e = [{ good: null, tried: -Infinity }, shared, memory.get(key)].filter(Boolean).reduce((a, b) => (b.tried > a.tried ? b : a));
    const usable = (g) => g && now() - g.at <= staleMs;
    if (now() - e.tried >= ttlMs || (!usable(e.good) && e.busy && now() - e.tried < timeoutMs + 1000)) {
      const attempt = (async () => {
        await save(key, { good: e.good, tried: now(), busy: true });
        let good = e.good;
        let timer;
        try {
          const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), timeoutMs); });
          const next = { at: now(), ...await Promise.race([run(), limit]) };
          good = settle ? settle(good, next) : next;
        } catch (err) {
          console.warn(`${name}: ${key} read failed: ${err?.message}`); // keep the last good read
        } finally { clearTimeout(timer); }
        e = { good, tried: now(), busy: false };
        await save(key, e);
      })();
      ctx?.waitUntil?.(attempt);
      await attempt;
    }
    return usable(e.good) ? e.good : null;
  };
};
