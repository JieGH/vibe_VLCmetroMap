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
