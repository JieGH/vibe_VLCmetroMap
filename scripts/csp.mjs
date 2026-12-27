// The Content-Security-Policy of the page, one source for the website and the apps (#436). vite.config.js puts it
// into index.html as a meta tag at build time, so the browser, the Android WebView and the iPhone WKWebView read the same text.
// Every host here is one the code reaches; scripts/csp.test.js fails when src names a host that is missing, or this names one that is unused.
// frame-ancestors is ignored in a meta tag, so public/_headers sets it for the website.

// Fetched by fetch(): the live feeds, the geocoder, the feedback fallback and the map's fallback tiles and glyphs.
const CONNECT = [
  'https://xarxa.net', // the apps call our own server by its full address (the website uses /api on its own origin)
  'https://vibe-vlcmetromap.jie-lei-contact.workers.dev', // feedback fallback when xarxa.net does not answer
  'https://www.fgv.es', // Metrovalencia arrivals, called directly by the apps
  'https://gtfsrt.renfe.com',
  'https://tiempo-real.renfe.com',
  'wss://info.adif.es', // Adif departures (Nord), a WebSocket
  'https://geoportal.emtvalencia.es', // EMT stop arrivals
  'https://geoportal.valencia.es', // EMT bus positions
  'https://api.softoursistemas.com', // MetroBus arrivals
  'https://www.cartociudad.es', // address search
  'https://protomaps.github.io', // glyphs of the fallback map
  'https://*.basemaps.cartocdn.com', // fallback map tiles
  'https://server.arcgisonline.com', // fallback map tiles
];
// The GitHub APK asks GitHub for its newest release; the Google Play build never does (src/utils/platform.js).
const GITHUB = 'https://api.github.com';

/** @param {{ scriptHashes?: string[], play?: boolean }} opts sha256 hashes of the inline scripts of index.html */
export function buildCsp({ scriptHashes = [], play = false } = {}) {
  const connect = play ? CONNECT : [...CONNECT, GITHUB];
  const tiles = ['https://*.basemaps.cartocdn.com', 'https://server.arcgisonline.com'];
  return [
    "default-src 'self'",
    // No 'unsafe-eval' and no 'unsafe-inline': the one inline script (the theme, before first paint) is allowed by its hash.
    `script-src 'self' ${scriptHashes.map((h) => `'${h}'`).join(' ')}`.trim(),
    // 'unsafe-inline' for styles only: the start screen of index.html has style attributes, and the dev server injects <style>.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${tiles.join(' ')}`,
    "font-src 'self'",
    `connect-src 'self' ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}
