import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildCsp } from './csp.mjs';

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === '__hunt__' ? [] : walk(p);
  return /\.(js|jsx)$/.test(e.name) && !/\.test\.jsx?$/.test(e.name) ? [p] : [];
});
// The readers the apps also run (ADR-0040).
const READERS = ['netlify/status-sources/airport.js', 'netlify/status-sources/metrobus.js', 'netlify/status-sources/renfe.js'];
// Hosts fetched but written out nowhere: Renfe's alerts say which of their pages to read.
const FROM_FEEDS = ['www.renfe.com', 'grupo.renfe.com'];
const source = [...walk('src'), ...READERS].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const hosts = new Set([...FROM_FEEDS, ...[...source.matchAll(/(?:https?|wss?):\/\/([a-z0-9][a-z0-9.-]*\.[a-z]{2,})/g)].map((m) => m[1])]);

// Hosts that src only shows as a link or a credit (an <a href> the system opens), so a policy does not need them.
// Never add one that is fetched. Only addresses written out in full are found, not ones put together from parts.
const LINK_ONLY = new Set([
  'github.com', 'www.metrovalencia.es', 'www.emtvalencia.es',
  'www.w3.org', // an XML namespace name, never fetched
  'www.openstreetmap.org', 'protomaps.com', 'opendata.vlci.valencia.es', 'data.renfe.com', 'www.adif.es', 'www.scne.es',
]);

const csp = buildCsp({ scriptHashes: ['sha256-abc='] });
const policyHosts = [...csp.matchAll(/(?:https|wss):\/\/([a-z0-9*][a-z0-9.*-]*)/g)].map((m) => m[1]);
const allowed = (host) => policyHosts.some((p) => p === host || (p.startsWith('*.') && host.endsWith(p.slice(1))));

describe('Content-Security-Policy', () => {
  it('allows every server src reaches', () => {
    const missing = [...hosts].filter((h) => !LINK_ONLY.has(h) && !allowed(h));
    expect(missing).toEqual([]);
  });

  it('names no server src does not use', () => {
    const unused = policyHosts.filter((p) => ![...hosts].some((h) => p === h || (p.startsWith('*.') && h.endsWith(p.slice(1)))));
    expect(unused).toEqual([]);
  });

  it.each(['public/privacy.html', 'public/privacy/en.html'])('names only servers that %s tells people about', (file) => {
    const policy = fs.readFileSync(file, 'utf8');
    const connect = csp.match(/connect-src[^;]*/)[0];
    // Our second address and Renfe's notice pages (any host of renfe.com) are named by their domain only.
    const domain = (h) => (h.endsWith('workers.dev') ? 'workers.dev' : h.replace('*.', ''));
    const named = (h) => (FROM_FEEDS.includes(h) ? /(?<![\w.-])renfe\.com/.test(policy) : policy.includes(domain(h)));
    const silent = policyHosts.filter((h) => connect.includes(h) && !named(h));
    expect(silent).toEqual([]);
  });

  it('has no unsafe-eval and no inline scripts without a hash', () => {
    expect(csp).not.toContain('unsafe-eval');
    expect(csp.match(/script-src[^;]*/)[0]).not.toContain('unsafe-inline');
  });

  it('asks GitHub for updates only outside the Google Play build', () => {
    expect(buildCsp()).toContain('https://api.github.com');
    expect(buildCsp({ play: true })).not.toContain('api.github.com');
  });
});
