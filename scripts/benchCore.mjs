// The pure parts of scripts/bench.mjs, kept apart so a test can import them without starting a browser.

export const DEFAULT_CACHE_CONTROL = 'public, max-age=0, must-revalidate'; // what Cloudflare sends for a file no rule names

// A _headers file: a path line (`*` matches any text), then indented `Name: value` lines. Comments start with #.
export function parseHeaders(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      const i = line.indexOf(':');
      rules.at(-1)?.headers.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
    } else rules.push({ pattern: new RegExp(`^${line.trim().split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`), headers: [] });
  }
  return rules;
}

// Cloudflare applies every rule that matches and joins the values of a header set twice with ", ".
// shortcut: no `:placeholder` segments and no `! Name` detach lines, because our file uses neither; add them if it starts to.
export function cacheControlFor(rules, pathname) {
  const values = rules.filter((r) => r.pattern.test(pathname)).flatMap((r) => r.headers.filter(([n]) => n === 'cache-control').map(([, v]) => v));
  return values.length ? values.join(', ') : DEFAULT_CACHE_CONTROL;
}

// Runs in the page before the app (Playwright serialises it, so it uses nothing from outside). Only Date moves:
// performance.now and the timers keep real speed, so the timings stay true.
export function shiftDate(offsetMs) {
  const Real = Date;
  globalThis.Date = new Proxy(Real, {
    construct: (t, a, nt) => Reflect.construct(t, a.length ? a : [Real.now() + offsetMs], nt),
    get: (t, k) => (k === 'now' ? () => Real.now() + offsetMs : Reflect.get(t, k, t)),
    apply: () => new globalThis.Date().toString(),
  });
}

// The zoomOut task. One frame: { dt, view, tiles: [[z, x, y], ...], picture }, where view and picture are
// [west, south, east, north]; picture is null while the Region Picture does not show. A grid of 10 x 20 points of the
// view is empty (no tile, no picture) or rough (picture only); the times count the frames with more than 2 % of it.
const mercX = (lng) => (lng + 180) / 360;
const mercY = (lat) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
function shares({ view, tiles, picture }) {
  const [x0, x1, y0, y1] = [mercX(view[0]), mercX(view[2]), mercY(view[3]), mercY(view[1])];
  const p = picture && [mercX(picture[0]), mercX(picture[2]), mercY(picture[3]), mercY(picture[1])];
  let empty = 0, rough = 0;
  for (let i = 0; i < 10; i++) for (let j = 0; j < 20; j++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / 10, y = y0 + ((y1 - y0) * (j + 0.5)) / 20;
    if (tiles.some(([z, tx, ty]) => Math.floor(x * 2 ** z) === tx && Math.floor(y * 2 ** z) === ty)) continue;
    if (p && x >= p[0] && x <= p[1] && y >= p[2] && y <= p[3]) rough++; else empty++;
  }
  return { empty: empty / 200, rough: rough / 200 };
}
export function zoomSummary(frames) {
  let emptyMs = 0, roughMs = 0, worst = 0, late = 0;
  for (const f of frames) {
    const { empty, rough } = shares(f);
    if (empty > 0.02) emptyMs += f.dt;
    if (rough > 0.02) roughMs += f.dt;
    worst = Math.max(worst, empty);
    if (f.dt > 34) late++;
  }
  // `ready` can come and go while tiles are asked for; done is the start of the last stretch.
  const settled = frames.findLast((f, i) => f.ready && !frames[i - 1]?.ready);
  return { emptyMs: Math.round(emptyMs), emptyPct: Math.round(worst * 100), roughMs: Math.round(roughMs), late, done: settled ? Math.round(settled.t) : null };
}
