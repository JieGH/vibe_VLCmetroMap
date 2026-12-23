// Which places of a route a report may name (ADR-0029 decision 16). Shared by the app and the server, which also masks for older apps.
// Only a public stop or station is named: a pin, an address or the person's own place could be a home or a workplace.
export const PUBLIC_KINDS = new Set(['station', 'busStop']);
export const PRIVATE_PLACE = 'Pin or address';

/** A coordinate to 3 decimals, about 100 m. */
export const round3 = (v) => Math.round(v * 1000) / 1000;

/** Only the site a visit came from: a full page address could hold a search or a place. Null when there is none. */
export const siteOf = (referrer) => {
  try { const u = new URL(referrer); return `${u.protocol}//${u.host}`; } catch { return null; }
};
