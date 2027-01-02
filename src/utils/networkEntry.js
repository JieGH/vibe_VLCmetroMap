// What one network's reads become in the /api/service-status answer. The server and a native app's Direct Read (ADR-0040) share it, so
// both give the same result for the same source text. Imports nothing of either: no environment, no route, no app code.
import { fullText, seriousness } from './operatorNotices.js';

export const DEFAULT_TTL_MS = 10 * 60 * 1000; // how often a source without its own `ttlMs` is read
// For EMT's page in the app, which is read at a check: 15 s less than 10 minutes, as the second check after a read can come a little sooner.
export const EMT_DIRECT_TTL_MS = DEFAULT_TTL_MS - 15_000;
export const NO_DATA = { checkedAt: null, notices: null };

/** A reader gives the notices alone, or with the operator's date and whether some could not be read. */
export const asRead = (out) => (Array.isArray(out) ? { notices: out } : out);

// One text is one notice (ADR-0033 decision 8), with the lines joined and the more serious kind: FGV sends an incident once per line, and the
// home page lists it again. The text is Spanish's, else the first: an entry with a Valencian text only is no repeat of one that only has Spanish
// (EMT keeps unpaired sections of the two languages apart). Other dates, another notice.
const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
function withoutRepeats(notices) {
  const byText = new Map();
  for (const n of notices) {
    const [lang, t] = n.texts?.es ? ['es', n.texts.es] : Object.entries(n.texts ?? {})[0] ?? [];
    const key = t ? JSON.stringify([lang, flat(fullText(t)), n.start, n.end]) : n;
    const first = byText.get(key);
    if (!first) { byText.set(key, n); continue; }
    const lines = [...new Set([...first.lines ?? [], ...n.lines ?? []])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    // The more serious one gives the kind, and its texts win, so a disruption said in one language only is not lost.
    const [less, more] = seriousness(n) > seriousness(first) ? [first, n] : [n, first];
    const stops = [...new Set([...first.stops ?? [], ...n.stops ?? []])];
    byText.set(key, { ...first, lines, ...(stops.length && { stops }), kind: more.kind, texts: { ...less.texts, ...more.texts } });
  }
  return [...byText.values()];
}

// The time is that of the oldest part. `partial`: a part could not be read, so an empty list does not mean Normal.
export function together(parts) {
  const good = parts.filter(Boolean);
  if (!good.length) return NO_DATA;
  const updatedAt = good.find(g => g.updatedAt)?.updatedAt;
  return {
    checkedAt: new Date(Math.min(...good.map(g => g.at))).toISOString(),
    notices: withoutRepeats(good.flatMap(g => g.notices)),
    ...(updatedAt && { updatedAt }),
    ...((good.length < parts.length || good.some(g => g.partial)) && { partial: true }),
  };
}
