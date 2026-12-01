// Update check for the Capacitor Android app: asks GitHub for the release marked Latest, compares it with the
// installed versionName and keeps the small amount of state the prompt policy needs. Android only: the caller
// gates it (see useAppUpdate). Nothing from the answer is ever opened; the download links are constants.
import { App as CapApp } from '@capacitor/app';

export const RELEASES_API = 'https://api.github.com/repos/JieGH/vibe_VLCmetroMap/releases/latest';
export const APK_NAME = 'Xarxa-capacitor.apk';
const TIMEOUT_MS = 8000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const PROMPT_GAP_MS = 3 * DAY_MS;

export const KEYS = {
  attempt: 'xarxa_update_attempt', // when the last automatic or manual check ran
  known: 'xarxa_update_known', // the newest version seen, until the installed one catches up
  prompt: 'xarxa_update_prompt', // { last, seen: [versions already offered] }
};

const parts = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** Numeric per part: 1.10.0 is newer than 1.9.2. Returns 1, 0 or -1; null when either side is unreadable. */
export const compareVersions = (a, b) => {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
};

/** The installed versionName (e.g. "1.14.0"), or null when it cannot be read. */
export const getInstalledVersion = async () => {
  try {
    const { version } = await CapApp.getInfo();
    return parts(version) ? String(version).replace(/^v/, '') : null;
  } catch {
    return null;
  }
};

/**
 * Reads GitHub's answer as untrusted input. Returns the version string when a real release has the APK,
 * `null` when the release is a draft, a pre-release or has no uploaded APK (not an update), and throws when
 * the answer is malformed.
 */
const releaseVersion = (data) => {
  const tag = data && typeof data === 'object' ? data.tag_name : null;
  if (typeof tag !== 'string' || !/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Error('bad release');
  if (data.draft || data.prerelease) return null;
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const hasApk = assets.some((a) => a && a.name === APK_NAME && a.state === 'uploaded');
  return hasApk ? tag.replace(/^v/, '') : null;
};

/**
 * @param {string|null} installed versionName of this app
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{status:'update',version:string}|{status:'current'}|{status:'error'}>}
 */
export const checkForUpdate = async (installed, fetchFn = (...a) => fetch(...a)) => {
  if (!parts(installed)) return { status: 'error' };
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, TIMEOUT_MS);
  });
  // The body counts inside the timeout; CapacitorHttp patches fetch on native, so abort alone is not enough.
  const run = (async () => {
    const res = await fetchFn(RELEASES_API, {
      signal: controller.signal,
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`http ${res.status}`);
    return res.json();
  })();
  run.catch(() => {});
  try {
    const version = releaseVersion(await Promise.race([run, timeout]));
    return version && compareVersions(version, installed) === 1 ? { status: 'update', version } : { status: 'current' };
  } catch {
    return { status: 'error' };
  } finally {
    clearTimeout(timer);
  }
};

// ---- State: localStorage, with a session memory so a failing storage cannot cause repeated requests.

const defaultStorage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};
const read = (storage, key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const write = (storage, key, value) => { try { storage?.setItem(key, value); } catch { /* kept in memory */ } };
const drop = (storage, key) => { try { storage?.removeItem(key); } catch { /* ignore */ } };

let sessionAttempt = 0;
/** Forgets the in-session attempt time (tests). */
export const resetSession = () => { sessionAttempt = 0; };

export const storageWorks = (storage = defaultStorage()) => {
  try {
    storage.setItem('xarxa_update_probe', '1');
    const ok = storage.getItem('xarxa_update_probe') === '1';
    storage.removeItem('xarxa_update_probe');
    return ok;
  } catch {
    return false;
  }
};

/** True when the last attempt is 24 h old or more. A last attempt in the future (clock moved back) counts as old. */
export const isAutoCheckDue = (now = Date.now(), storage = defaultStorage()) => {
  const last = Math.max(sessionAttempt, Number(read(storage, KEYS.attempt)) || 0);
  return !last || last > now || now - last >= DAY_MS;
};

export const noteAttempt = (now = Date.now(), storage = defaultStorage()) => {
  sessionAttempt = now;
  write(storage, KEYS.attempt, String(now));
};

/** The remembered newer version, or null. Clears it once the installed version has caught up. */
export const getKnownVersion = (installed, storage = defaultStorage()) => {
  const known = read(storage, KEYS.known);
  if (known && compareVersions(known, installed) === 1) return known;
  if (known) drop(storage, KEYS.known);
  return null;
};

/** Stores or clears the known version after a check. An error changes nothing. */
export const recordResult = (result, storage = defaultStorage()) => {
  if (result.status === 'update') write(storage, KEYS.known, result.version);
  else if (result.status === 'current') drop(storage, KEYS.known);
};

/** The automatic check: at most one attempt per 24 h, recorded before the request so a failure counts too. */
export const autoCheck = async (installed, { now = Date.now(), storage = defaultStorage(), fetchFn } = {}) => {
  if (!isAutoCheckDue(now, storage)) return null;
  noteAttempt(now, storage);
  const result = await checkForUpdate(installed, fetchFn);
  recordResult(result, storage);
  return result;
};

const readPrompt = (storage) => {
  try {
    const p = JSON.parse(read(storage, KEYS.prompt));
    return { last: Number(p?.last) || 0, seen: Array.isArray(p?.seen) ? p.seen : [] };
  } catch {
    return { last: 0, seen: [] };
  }
};

/** Each version prompts once ever, and at most one prompt per 3 days. No working storage: no automatic prompt. */
export const canPrompt = (version, now = Date.now(), storage = defaultStorage()) => {
  if (!storageWorks(storage)) return false;
  const { last, seen } = readPrompt(storage);
  return !seen.includes(version) && (!last || last > now || now - last >= PROMPT_GAP_MS);
};

/** Any way of closing the prompt counts as seen, so this is written when it opens. */
export const markPrompted = (version, now = Date.now(), storage = defaultStorage()) => {
  const { seen } = readPrompt(storage);
  write(storage, KEYS.prompt, JSON.stringify({ last: now, seen: [...seen, version].slice(-20) }));
};
