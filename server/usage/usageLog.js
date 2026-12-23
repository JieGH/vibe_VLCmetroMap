// The Usage Log (ADR-0029): one row per event in the D1 table `events`. It lives outside netlify/functions because
// every file there becomes a Netlify function. Netlify and the LAN server have no USAGE_DB, so there it does nothing.
// A failure here must never change an answer or a Telegram message, so every error is swallowed.
import { isEventRateLimited } from './clientFilters.js';

const TYPES = new Set(['user_visit', 'station_access', 'map_pin', 'route', 'incident', 'api_trouble', 'feedback']);
const SESSION = /^[A-Za-z0-9_-]{8,64}$/;
const TROUBLE_APIS = new Set(['bus', 'train']);
const TROUBLE_KINDS = new Set(['blocked', 'rate-limited', 'server-error', 'unreachable']);
const MAX_LEGS = 10;
// The free plan allows 100,000 written rows a day, and the index counts as a write.
const IP_LIMIT = 200;
const GLOBAL_LIMIT = 2000;

const madridDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });

const str = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(Math.trunc(v), 1e9)) : null);
const round3 = (v) => Math.round(v * 1000) / 1000;
const strList = (v, n, max) => (Array.isArray(v) ? v.slice(0, n).map((s) => str(String(s ?? ''), max)) : null);
// A source such as "https://x/app.js?v=1:10:5" keeps its file and position, not its query string.
const cleanSource = (s) => {
  const v = str(s, 300);
  if (!v || !/[?#]/.test(v)) return str(v, 100);
  return str(v.split(/[?#]/)[0] + (v.match(/(:\d+){1,2}$/)?.[0] ?? ''), 100);
};

function legOf(l) {
  if (l?.type === 'walk') return { type: 'walk', metres: num(l.metres) };
  return { type: 'ride', mode: str(l?.mode, 60), lines: strList(l?.lines, 6, 60), from: str(l?.from, 60), to: str(l?.to, 60) };
}

/** [name, detail] of a known event type. */
function describe(data) {
  switch (data.type) {
    case 'user_visit':
      return [null, { mode: data.mode === 'dashboard' || data.mode === 'map' ? data.mode : null }];
    case 'station_access':
      return [str(data.station, 100), null];
    case 'map_pin': {
      const [lng, lat] = Array.isArray(data.coordinates) ? data.coordinates : [];
      return [null, { lat: Number.isFinite(lat) ? round3(lat) : null, lng: Number.isFinite(lng) ? round3(lng) : null }];
    }
    case 'route': {
      const legs = (Array.isArray(data.legs) ? data.legs : []).slice(0, MAX_LEGS).map(legOf);
      const rides = legs.filter((l) => l.type === 'ride');
      const name = rides.length ? `${rides[0].from ?? '?'} → ${rides[rides.length - 1].to ?? '?'}` : null;
      return [name, { stage: data.stage === 'started' ? 'started' : 'opened', totalMin: num(data.totalMin), transfers: num(data.transfers), walkMetres: num(data.walkMetres), legs }];
    }
    case 'incident':
      return [str(data.error, 200), { source: cleanSource(data.source) }];
    case 'api_trouble':
      return [TROUBLE_APIS.has(data.api) ? data.api : null, {
        kind: TROUBLE_KINDS.has(data.kind) ? data.kind : null,
        status: num(data.status),
        recovered: typeof data.recovered === 'boolean' ? data.recovered : null,
        downForMs: num(data.downForMs),
      }];
    default: // feedback: the message only, never the email
      return [null, { text: str(data.message, 1000) }];
  }
}

async function write({ env, clientInfo, data, now }) {
  try {
    if (!data || typeof data.type !== 'string' || !TYPES.has(data.type)) return;
    // Per IP first, so a limited IP does not use up the global cap.
    if (isEventRateLimited(`usage:${clientInfo?.ip}`, now, IP_LIMIT) || isEventRateLimited('usage:*', now, GLOBAL_LIMIT)) return;
    const meta = data.type === 'feedback' && data.metadata && typeof data.metadata === 'object' ? data.metadata : data;
    const at = new Date(now);
    const [name, detail] = describe(data);
    await env.USAGE_DB
      .prepare('INSERT INTO events (at, day, session, type, name, platform, lang, country, city, version, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        at.toISOString(), madridDay.format(at),
        typeof data.session === 'string' && SESSION.test(data.session) ? data.session : null,
        data.type, name, str(meta.platform, 60), str(meta.language, 20), str(clientInfo?.country, 10), str(clientInfo?.city, 60),
        str(meta.appVersion, 40), detail ? JSON.stringify(detail) : null,
      )
      .run();
  } catch (err) {
    console.error('[usage] write failed', err?.name); // never the message: it could hold event data
  }
}

/** Stores one event. With a ctx the write finishes after the answer; without one, the caller awaits it. */
export function logEvent({ env, ctx, clientInfo, data, now = Date.now() }) {
  if (!env?.USAGE_DB) return;
  const done = write({ env, clientInfo, data, now });
  try {
    if (ctx?.waitUntil) return void ctx.waitUntil(done);
  } catch { /* the write still runs */ }
  return done;
}
