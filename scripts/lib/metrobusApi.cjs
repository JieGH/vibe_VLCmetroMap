// Shared by the MetroBus build and audit scripts: operator API base, browser User-Agent (required), pause and one-retry GET.
const API = 'https://api.softoursistemas.com/metrobus';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const PAUSE_MS = 300;
const TIMEOUT_MS = 20000; // busy stops answer in 5-8 s (#203)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET API + path. Returns { status, body } (body is text); status 0 after the retry failed (body = error text). Retries once on a network error, timeout or 5xx. */
const get = async (p, retry = true) => {
  try {
    const res = await fetch(`${API}${p}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.text();
    if (res.status >= 500 && retry) throw new Error(String(res.status));
    return { status: res.status, body };
  } catch (e) {
    if (!retry) return { status: 0, body: String(e) };
    await sleep(1000);
    return get(p, false);
  }
};

module.exports = { API, UA, PAUSE_MS, TIMEOUT_MS, sleep, get };
