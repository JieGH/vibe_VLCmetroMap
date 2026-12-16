// Same-origin route to Renfe's live feeds (#214, ADR-0020). Renfe sends no CORS header, so a browser cannot call it.
// Only the paths below are forwarded, and only as a read, so this cannot become an open relay (as metro-proxy.js).
// The Vite dev proxy (vite.config.js), the Cloudflare worker and server/app.js use the same allow-list.
const GTFSRT = 'https://gtfsrt.renfe.com';
const TIEMPO_REAL = 'https://tiempo-real.renfe.com';
const GTFSRT_PATH = /^\/(?:vehicle_positions|trip_updates)(?:_LD)?\.json$|^\/alerts\.json$/;
const TIEMPO_REAL_PATH = /^\/renfe-visor\/flota\.json$|^\/renfe-json-cutter\/write\/salidas\/estacion\/\d{5}\.json$/;
export const CACHE_SECONDS = 30;
const TIMEOUT_MS = 8000;
// Renfe answers a bare scripted client differently from a browser.
export const RENFE_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

/** Upstream URL for an /api/renfe/... pathname, or null when the path is not on the allow-list. */
export function renfeUpstreamUrl(pathname) {
  const path = pathname.replace(/^\/api\/renfe/, '');
  if (GTFSRT_PATH.test(path)) return GTFSRT + path;
  if (TIEMPO_REAL_PATH.test(path)) return TIEMPO_REAL + path;
  return null;
}

const reply = (body, status, headers = {}) =>
  new Response(body, { status, headers: { 'Content-Type': 'application/json', ...headers } });

export const createRenfeProxy = (fetchImpl) => async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply('{"error":"Method not allowed"}', 405);
  const upstreamUrl = renfeUpstreamUrl(new URL(req.url).pathname);
  if (!upstreamUrl) return reply('{"error":"Not found"}', 404);
  try {
    const upstream = await fetchImpl(upstreamUrl, {
      headers: { 'User-Agent': RENFE_USER_AGENT, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await upstream.text();
    // Only a good answer is cached, so a Renfe hiccup is not served for 30 s.
    const cache = upstream.ok ? { 'Cache-Control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}` } : {};
    return reply(body, upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json', ...cache });
  } catch {
    return reply('{"error":"Renfe unreachable"}', 502);
  }
};

export default createRenfeProxy((...args) => fetch(...args));

export const config = { path: '/api/renfe/*' };
