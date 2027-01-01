// Bot and developer filters and the per-key event limiter, shared by the telemetry and feedback handlers.
export const BOT_UA_REGEX = /(bot|spider|crawl|slurp|mediapartners|googlebot|bingbot|yandex|duckduckbot|baiduspider|sogou|exabot|facebot|ia_archiver|semrush|ahrefs|mj12bot|dotbot|petalbot|headlesschrome|phantomjs|selenium|puppeteer|playwright|cypress|python|curl|wget|httpclient|postman|go-http|java|zgrab|censys|shodan|nmap)/i;

export function isBot(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') return true;
  return BOT_UA_REGEX.test(userAgent);
}

export const DEV_IPS = new Set([
  '127.0.0.1',
  '::1',
]);

// The owner's IP prefix and device (`screen|timezone|language`) come from the environment, read at call time.
// Unset, empty or incomplete matches nobody.
export function isDevRequest(clientInfo, data) {
  const ip = clientInfo?.ip || '';
  const env = (typeof process !== 'undefined' && process.env) || {};
  if (DEV_IPS.has(ip) || (env.OWNER_IP_PREFIX && ip.startsWith(env.OWNER_IP_PREFIX))) {
    return true;
  }
  if (data?.isDev) {
    return true;
  }
  const [size, zone, locale] = String(env.OWNER_DEVICE || '').split('|');
  if (!size || !zone || !locale) return false;
  const screen = String(data?.screen || '');
  const tz = String(data?.timezone || '');
  const lang = String(data?.language || data?.languages || '');
  return screen.includes(size) && tz === zone && lang.includes(locale);
}

// shortcut: per-isolate limit, use a Durable Object/KV or Cloudflare rate-limit rule if flooding is seen
// Per-key counts per 10 minutes for events that reach the owner's Telegram (pins, routes, incidents, feedback), and
// for Usage Log writes (keys `usage:`); those share the map and its 2000-key cap, so a flood can evict the others.
// The Map is kept in least-recently-used order and capped, so spoofed IPs cannot grow it without bound.
const EVENT_LIMIT = 20;
const EVENT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 2000;
const recentEvents = new Map();

export function isEventRateLimited(key, now = Date.now(), limit = EVENT_LIMIT) {
  const seen = recentEvents.get(key);
  recentEvents.delete(key);
  const entry = !seen || now - seen.since > EVENT_WINDOW_MS ? { since: now, count: 0 } : seen;
  entry.count += 1;
  recentEvents.set(key, entry);
  if (recentEvents.size > MAX_TRACKED_KEYS) recentEvents.delete(recentEvents.keys().next().value);
  return entry.count > limit;
}
