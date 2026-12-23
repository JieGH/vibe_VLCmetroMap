// The Usage Log (ADR-0029): one row per event in the D1 table `events`. It lives outside netlify/functions because
// every file there becomes a Netlify function. Netlify and the LAN server have no USAGE_DB, so there it does nothing.
// A failure here must never change an answer or a Telegram message, so every error is swallowed.
import { madridDay } from '../../src/utils/operatorNotices.js';
import { isEventRateLimited } from './clientFilters.js';

const TYPES = new Set(['user_visit', 'station_access', 'map_pin', 'route', 'incident', 'api_trouble', 'feedback', 'feature_open', 'unmet_need']);
// feature, need and reason come from fixed lists; a feature_open name is free text, cut to 100.
const FEATURES = new Set(['bus_stop', 'bus_line', 'renfe_station', 'renfe_train', 'flight_board', 'network_status', 'search', 'locate', 'timetable', 'dashboard']);
const NEEDS = new Set(['no_journey', 'no_results']);
const NEED_REASONS = new Set(['no_journey', 'regional_only', 'no_stop_near']);
const SESSION = /^[A-Za-z0-9_-]{8,64}$/;
// Also used by the Telegram message of the telemetry handler, so the two lists cannot drift apart.
export const TROUBLE_APIS = { bus: 'EMT bus (SAE)', train: 'FGV metro' };
export const TROUBLE_KINDS = new Set(['blocked', 'rate-limited', 'server-error', 'unreachable']);
const MAX_LEGS = 10;
// shortcut: these limits are per isolate and reset on restart, so they do not hold the free plan's 100,000 written
// rows a day (the index counts as a write); 2000 per 10 minutes alone would allow 288,000. Move to a Durable Object
// or a Cloudflare rate-limit rule when the daily row count nears the plan.
const IP_LIMIT = 200;
const GLOBAL_LIMIT = 2000;

const str = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(Math.trunc(v), 1e9)) : null);
export const round3 = (v) => Math.round(v * 1000) / 1000;
const strList = (v, n, max) => (Array.isArray(v) ? v.slice(0, n).map((s) => str(String(s ?? ''), max)) : null);
// Also used for the incident message in Telegram. A '/' cannot end an address's local part, so "@scope/pkg" paths
// in a stack survive, and no '/' or ':' can sit in its domain, so Safari's frames ("f@https://...") do too.
// Personal data that can sit in an error text: email addresses, IPs and coordinates (3 or more decimals, about
// 100 m). IPv6 is only caught in its full 8-group form, and a street written outside an absolute URL is not caught.
export const redact = (v) => v
  .replace(/[^\s@<>"'/]+@[^\s@<>"'/:]+\.[A-Za-z]{2,}/g, '[email]')
  .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]')
  .replace(/\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi, '[ip]')
  .replace(/-?\b\d+\.\d{3,}\b/g, '[coord]');
// A street can sit in a URL path, so an error text keeps only the origin of a URL. Redact before cutting to length.
export const cleanError = (e) => {
  const v = str(typeof e === 'string' ? e : null, 2000);
  return v && str(redact(v.replace(/https?:\/\/[^\s"'<>)]+/gi, (u) => { try { return new URL(u).origin; } catch { return ''; } })), 200);
};
// A source such as "https://x/app.js?v=1:10:5" keeps its file and position, not its query string.
export const cleanSource = (s) => {
  const v = str(s, 1000);
  if (!v) return null;
  const pos = v.match(/(:\d+){1,2}$/)?.[0] ?? '';
  return str(redact(/[?#]/.test(v) ? v.split(/[?#]/)[0] + pos : v), 100);
};

function legOf(l) {
  if (l?.type === 'walk') return { type: 'walk', metres: num(l.metres) };
  return { type: 'ride', mode: str(l?.mode, 60), lines: strList(l?.lines, 6, 60), from: str(l?.from, 60), to: str(l?.to, 60) };
}

/** [name, detail] of a known event type; null when its fixed fields are not on the list, so nothing is stored. */
function nameAndDetail(data) {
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
      return [cleanError(data.error), { source: cleanSource(data.source) }];
    case 'api_trouble':
      return [Object.hasOwn(TROUBLE_APIS, data.api) ? data.api : null, {
        kind: TROUBLE_KINDS.has(data.kind) ? data.kind : null,
        status: num(data.status),
        recovered: typeof data.recovered === 'boolean' ? data.recovered : null,
        downForMs: num(data.downForMs),
      }];
    case 'feedback': // the message only, never the email
      return [null, { text: str(data.message, 1000) }];
    case 'feature_open':
      return FEATURES.has(data.feature) ? [str(data.name, 100), { feature: data.feature }] : null;
    case 'unmet_need':
      return NEEDS.has(data.need) ? [data.need, { reason: NEED_REASONS.has(data.reason) ? data.reason : null }] : null;
    default:
      return [null, null];
  }
}

async function write({ env, clientInfo, data, now }) {
  try {
    if (!data || data.noLog || typeof data.type !== 'string' || !TYPES.has(data.type)) return;
    // Per IP first, so a limited IP does not use up the global cap.
    if (isEventRateLimited(`usage:${clientInfo?.ip}`, now, IP_LIMIT) || isEventRateLimited('usage:*', now, GLOBAL_LIMIT)) return;
    const meta = data.type === 'feedback' && data.metadata && typeof data.metadata === 'object' ? data.metadata : data;
    const at = new Date(now);
    const known = nameAndDetail(data);
    if (!known) return;
    const [name, detail] = known;
    await env.USAGE_DB
      .prepare('INSERT INTO events (at, day, session, type, name, platform, lang, country, city, version, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        at.toISOString(), madridDay(now),
        typeof data.session === 'string' && SESSION.test(data.session) ? data.session : null,
        data.type, name, str(meta.platform, 60), str(meta.language, 20), str(clientInfo?.country, 10), str(clientInfo?.city, 60),
        str(meta.appVersion, 40), detail ? JSON.stringify(detail) : null,
      )
      .run();
  } catch (err) {
    console.error('[usage] write failed', err?.name); // never the message: it could hold event data
  }
}

/** Stores one event, unless the client says it is the owner's own device (`noLog`). With a ctx the write finishes after the answer; without one, the caller awaits it. */
export function logEvent({ env, ctx, clientInfo, data, now = Date.now() }) {
  if (!env?.USAGE_DB) return;
  const done = write({ env, clientInfo, data, now });
  try {
    if (ctx?.waitUntil) return void ctx.waitUntil(done);
  } catch { /* the write still runs */ }
  return done;
}
