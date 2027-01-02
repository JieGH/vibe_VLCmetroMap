// @vitest-environment jsdom
// The operators' notices when our server does not answer (#574, #580, ADR-0040). The operators answer with the server tests' saved pages.
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { createServiceStatus } from '../../netlify/functions/service-status.js';
import { metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage, AJAX } from '../../netlify/status-sources/metrovalencia.js';
import { metrobus } from '../../netlify/status-sources/metrobus.js';
import { renfe, parseRenfeAlerts } from '../../netlify/status-sources/renfe.js';
import { airportNotices } from '../../netlify/status-sources/airport.js';
import { emt } from '../../netlify/status-sources/emt.js';
import { DEFAULT_TTL_MS, together } from '../utils/networkEntry.js';
import { DESKTOP_USER_AGENT } from '../utils/userAgent.js';

const cap = vi.hoisted(() => ({ native: true, platform: 'android' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => cap.platform } }));

const NOW = Date.parse('2026-12-23T10:00:00Z');
const fixture = (name) => fs.readFileSync(`netlify/tests/fixtures/${name}`, 'utf8');
const METGO = fixture('metrobus-avisos.html');
const FEED = fixture('renfe-alerts.json');
const page = (url) => fixture(url.includes('teruel') ? 'renfe-page-c5.html' : 'renfe-page-c3.html');

let server; // what xarxa.net does
let operators; // url -> Response
let mod;
const AENA = { es: fixture('aena-valencia-es.html'), va: fixture('aena-valencia-es.html'), en: fixture('aena-valencia-en.html') };
const aena = (url) => AENA[new URL(url).pathname.split('/')[1]];
const ok = (body) => Promise.resolve(new Response(body));
const lang = (url) => new URL(url).pathname.split('/').find((p) => ['es', 'ca', 'en'].includes(p));
const metro = (url, init) => {
  if (url === AJAX) return fixture(`metrovalencia-alerts-${/lang%3D(\w\w)/.exec(init.body)[1]}.json`);
  return url.includes('fgv.es') ? fixture('fgv-incidents.json') : fixture(`metrovalencia-${lang(url)}.html`);
};
const isMetro = (url) => /fgv\.es|metrovalencia\.es/.test(url);
const EMT = { es: fixture('emt-es.html'), ca: fixture('emt-ca.html') };
const isEmt = (url) => url.includes('www.emtvalencia.es');
const emtPage = (url) => EMT[url.includes('/ca/') ? 'ca' : 'es'];
const good = (url, init) => ok(isEmt(url) ? emtPage(url) : isMetro(url) ? metro(url, init) : url.includes('aena.es') ? aena(url) : url.includes('metgovalencia') ? METGO : url.includes('gtfsrt') ? FEED : page(url));
const noServer = () => Promise.reject(new TypeError('certificate'));
const answer = (networks) => () => ok(JSON.stringify({ networks }));
const calls = (host) => fetch.mock.calls.filter(([url]) => String(url).includes(host));
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const visit = async (ms) => { await flush(ms); act(() => { document.dispatchEvent(new Event('visibilitychange')); }); await flush(); };
const at = (minutes = 0) => new Date(Date.now() - minutes * 60_000).toISOString();
const old = (id, minutes = 5) => ({ checkedAt: at(minutes), notices: [{ id, kind: null, lines: [], texts: { es: { title: id } } }] });
const save = (networks) => localStorage.setItem('xarxa_notices', JSON.stringify(networks));
const saved = () => JSON.parse(localStorage.getItem('xarxa_notices'));
const everySaved = () => Object.fromEntries(['metrovalencia', 'emt', 'metrobus', 'renfe', 'airport'].map((n) => [n, old(n)]));

const restart = async () => { vi.resetModules(); mod = await import('./useServiceStatus'); };
const show = async () => {
  const r = renderHook(() => mod.useServiceStatus().networks);
  await flush();
  await act(() => vi.dynamicImportSettled());
  await flush();
  return r;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  cap.native = true;
  server = noServer;
  operators = good;
  vi.stubGlobal('fetch', vi.fn((url, init) => (String(url).includes('xarxa.net') || String(url).startsWith('/api') ? server() : operators(String(url), init))));
  await restart();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('MetroBus and Renfe notices when our server does not answer', () => {
  it('are read from the operators, and the other networks keep their saved notices', async () => {
    save(everySaved());
    const before = saved();
    const { result } = await show();
    const now = result.current;
    expect([now.metrobus.checkedAt, now.renfe.checkedAt]).toEqual([at(), at()]);
    expect(now.metrobus.notices).toHaveLength(6);
    expect(now.renfe.notices).toHaveLength(5);
    expect(now.emt).toEqual(before.emt);
    expect(saved()).toEqual(now);
  });

  it('are the same as the server gives for the same source text', async () => {
    const handler = createServiceStatus({ fetch: (url, init) => good(String(url), init), now: () => NOW, sources: [metrobus, renfe] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    const { result } = await show();
    expect(JSON.parse(JSON.stringify({ metrobus: result.current.metrobus, renfe: result.current.renfe }))).toEqual(networks);
    expect(calls('renfe.com/es').length).toBeGreaterThan(0); // the detail pages were followed
  });

  it('with nothing saved, leave EMT at No data', async () => {
    const nodata = { checkedAt: null, notices: null };
    const { result } = await show();
    expect(result.current.emt).toEqual(nodata);
  });

  it('with nothing saved and the Flight Board off, leave the airport out', async () => {
    localStorage.setItem('xarxa_flight_board_off', '1');
    await restart();
    const { result } = await show();
    expect(result.current.metrobus.notices).toHaveLength(6);
    expect(result.current).not.toHaveProperty('airport');
  });

  it('are not there when no operator answers either: nothing is made up', async () => {
    operators = noServer;
    const { result } = await show();
    expect(result.current).toBeNull();
  });

  it.each([['metgovalencia', 'renfe', 'metrobus'], ['gtfsrt', 'metrobus', 'renfe']])('one failing (%s) does not touch the other, and keeps its saved ones', async (host, fresh, kept) => {
    save(everySaved());
    const before = saved();
    operators = (url, init) => (url.includes(host) ? ok('<!doctype html><p>Blocked</p></html>') : good(url, init));
    const { result } = await show();
    expect(result.current[kept]).toEqual(before[kept]);
    expect(result.current[fresh].checkedAt).toBe(at());
  });

  it('one hanging holds up neither the other nor the next check', async () => {
    operators = (url, init) => (url.includes('metgovalencia') ? new Promise(() => {}) : good(url, init));
    const { result } = await show();
    expect(result.current.renfe.checkedAt).toBe(at());
    await flush(mod.POLL_MS);
    expect(calls('xarxa.net')).toHaveLength(2);
    expect(result.current.renfe.checkedAt).toBe(at());
  });

  it('does not wait for a Renfe page that hangs: the notices are those of the feed alone', async () => {
    operators = (url, init) => (url.includes('renfe.com/es') ? new Promise(() => {}) : good(url, init));
    const native = AbortSignal.timeout;
    AbortSignal.timeout = undefined; // the fake clock runs only the readers' own timer
    try {
      const { result } = await show();
      await flush(3000);
      const alone = together([{ at: NOW, notices: parseRenfeAlerts(JSON.parse(FEED)) }]).notices;
      expect(alone).toHaveLength(5);
      expect(JSON.parse(JSON.stringify(result.current.renfe.notices))).toEqual(JSON.parse(JSON.stringify(alone)));
    } finally { AbortSignal.timeout = native; }
  });

  it('works where AbortSignal.timeout is missing (older Android WebViews)', async () => {
    const native = AbortSignal.timeout;
    AbortSignal.timeout = undefined;
    try {
      const { result } = await show();
      expect(result.current.metrobus.notices).toHaveLength(6);
      expect(result.current.renfe.notices).toHaveLength(5);
    } finally { AbortSignal.timeout = native; }
  });

  it.each([
    ['our answer with No data', () => answer({ renfe: { checkedAt: null, notices: null } })],
  ])('asks no operator after %s', async (_, make) => {
    server = make();
    const { result } = await show();
    expect(result.current.renfe).toEqual({ checkedAt: null, notices: null });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([['a 5xx', () => Promise.resolve(new Response('{}', { status: 503 }))], ['a page that is not ours', () => ok('<p>Blocked')]])('reads them after %s', async (_, make) => {
    server = make;
    const { result } = await show();
    expect(result.current.renfe.notices).toHaveLength(5);
  });

  it.each([['the website', false, '/'], ['a device with ?directRead=0', true, '/?directRead=0']])('%s never asks an operator', async (_, native, path) => {
    cap.native = native;
    window.history.replaceState(null, '', path);
    server = () => Promise.resolve({ ok: false, status: 503, json: async () => ({}), text: async () => '' });
    await show();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads MetroBus at most every 10 minutes and Renfe at each check, our server first every time', async () => {
    await show();
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([1, 1]);
    await flush(60_000);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); }); // a quick return
    await flush();
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([1, 1]);
    await flush(mod.POLL_MS - 60_000);
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([1, 2]);
    await flush(mod.POLL_MS);
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([2, 3]);
    const order = fetch.mock.calls.map(([url]) => ['xarxa.net', 'metgovalencia', 'gtfsrt'].find((host) => String(url).includes(host))).filter(Boolean);
    expect(order).toEqual([
      'xarxa.net', 'metgovalencia', 'gtfsrt', // at the start
      'xarxa.net', // the quick return
      'xarxa.net', 'gtfsrt', // 5 minutes
      'xarxa.net', 'metgovalencia', 'gtfsrt', // 10 minutes
    ]);
  });

  it.each([
    ['gets no answer', noServer],
    ['gets a cut page', () => ok(METGO.slice(0, 3000))],
  ])('tries again after a minute when Met Go %s', async (_, fail) => {
    operators = (url, init) => (url.includes('metgovalencia') ? fail() : good(url, init));
    await show();
    const back = async (ms) => { await flush(ms); act(() => { document.dispatchEvent(new Event('visibilitychange')); }); await flush(); };
    await back(59_000);
    expect(calls('metgovalencia')).toHaveLength(1);
    operators = good;
    await back(2000);
    expect(calls('metgovalencia')).toHaveLength(2);
  });

  it('counts a refusal of Met Go for the whole 10 minutes', async () => {
    operators = (url, init) => (url.includes('metgovalencia') ? Promise.resolve(new Response('no', { status: 403 })) : good(url, init));
    await show();
    await flush(mod.POLL_MS);
    expect(calls('metgovalencia')).toHaveLength(1);
  });

  it('are never read in the background, also when our server gave up after the app was left', async () => {
    let fail;
    server = () => new Promise((_, reject) => { fail = reject; });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    await show();
    visibility.mockReturnValue('hidden');
    fail(new TypeError('no'));
    await flush();
    await act(() => vi.dynamicImportSettled());
    await flush(mod.POLL_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it('are replaced by the first good answer of our server, which a slower Direct Read does not overwrite', async () => {
    let finish;
    operators = (url, init) => (url.includes('metgovalencia') ? new Promise((resolve) => { finish = resolve; }) : good(url, init));
    const { result } = await show();
    const ours = { metrobus: old('ours', 2), renfe: old('ours too', 2) };
    server = answer(ours);
    await flush(mod.POLL_MS - 1000); // the Direct Read of MetroBus has no end yet
    await flush(1000);
    expect(result.current).toEqual(ours);
    finish(new Response(METGO));
    await flush();
    expect(result.current).toEqual(ours);
    expect(saved()).toEqual(ours);
  });

  it('are not replaced by an older read than the saved ones', async () => {
    save({ metrobus: old('later', -1), renfe: old('later', -1) });
    const { result } = await show(); // reads at NOW, a minute before the saved ones
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([1, 1]);
    expect([result.current.metrobus.notices[0].id, result.current.renfe.notices[0].id]).toEqual(['later', 'later']);
  });

  it('from a read kept from before our server answered, do not come back when it fails again', async () => {
    const visit = async () => { await flush(1000); act(() => { document.dispatchEvent(new Event('visibilitychange')); }); await flush(); };
    const { result } = await show(); // read at NOW
    const ours = { metrobus: { checkedAt: null, notices: null }, renfe: old('ours') };
    server = answer(ours);
    await visit();
    server = noServer;
    await visit(); // both kept reads are still in their interval
    expect(calls('xarxa.net')).toHaveLength(3);
    expect([calls('metgovalencia').length, calls('gtfsrt').length]).toEqual([1, 1]);
    expect(result.current).toEqual(ours);
    expect(saved()).toEqual(ours);
  });

  it('start no request once the app is hidden, and a read cut short that way is made again after a minute', async () => {
    let finish;
    operators = (url, init) => (url.includes('gtfsrt') ? new Promise((resolve) => { finish = resolve; }) : good(url, init));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const { result } = await show();
    visibility.mockReturnValue('hidden');
    finish(new Response(FEED));
    await flush();
    expect(calls('renfe.com/es')).toHaveLength(0);
    expect(result.current.renfe).toEqual({ checkedAt: null, notices: null });
    await flush(61_000);
    operators = good;
    visibility.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(calls('renfe.com/es').length).toBeGreaterThan(0);
    expect(result.current.renfe.notices).toHaveLength(5);
    visibility.mockRestore();
  });
});

describe("The airport's notices when our server does not answer", () => {
  const cut = (url) => ok(aena(url).slice(0, aena(url).indexOf('</section>')));

  it('are the same as the server gives for the same pages, marked partial as the flight count is missing', async () => {
    const handler = createServiceStatus({ fetch: (url, init) => good(String(url), init), now: () => NOW, sources: [airportNotices] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    const { result } = await show();
    expect(JSON.parse(JSON.stringify(result.current.airport))).toEqual({ ...networks.airport, partial: true });
    expect(Object.keys(result.current.airport.notices[0].texts)).toEqual(['es', 'ca', 'en']);
    expect(calls('aena.es').map(([, init]) => init.headers['User-Agent'])).toEqual(Array(3).fill(DESKTOP_USER_AGENT));
  });

  it('are partial also with no notice, so the network never reads as Normal', async () => {
    operators = (url, init) => (url.includes('aena.es') ? ok(fixture('aena-valencia-none.html')) : good(url, init));
    const { result } = await show();
    expect(result.current.airport).toEqual({ checkedAt: at(), notices: [], partial: true });
  });

  it('replace an older saved answer, but not a younger one', async () => {
    save({ airport: old('older') });
    const first = await show();
    expect(first.result.current.airport.notices[0].id).toBe('airport-0');
    first.unmount();
    save({ airport: old('younger', -1) });
    await restart();
    const { result } = await show();
    expect(result.current.airport.notices[0].id).toBe('younger');
  });

  it('are read at most every 10 minutes', async () => {
    await show();
    await visit(mod.POLL_MS);
    expect(calls('aena.es')).toHaveLength(3);
    await visit(mod.POLL_MS);
    expect(calls('aena.es')).toHaveLength(6);
  });

  it.each([
    ['gets no answer', noServer],
    ['gets a cut page', () => ok('<!DOCTYPE html><html><body class="aeropuerto-home">')],
  ])('keep the other languages when one %s', async (_, fail) => {
    operators = (url, init) => (url.includes('aena.es/es/') ? fail() : good(url, init));
    const { result } = await show();
    expect(Object.keys(result.current.airport.notices[0].texts)).toEqual(['ca', 'en']);
    await visit(61_000); // something was read, so the 10 minutes count
    expect(calls('aena.es')).toHaveLength(3);
  });

  it.each([['gets no answer', noServer], ['gets cut pages', cut]])('are asked again after a minute when every page %s', async (_, fail) => {
    operators = (url, init) => (url.includes('aena.es') ? fail(url) : good(url, init));
    const { result } = await show();
    expect(result.current.airport.notices).toBeNull();
    operators = good;
    await visit(61_000);
    expect(calls('aena.es')).toHaveLength(6);
    expect(result.current.airport.notices).toHaveLength(1);
  });

  it.each([
    ['refusals', () => Promise.resolve(new Response('no', { status: 403 }))],
    ['whole pages we cannot use', () => ok('<!DOCTYPE html><p>Blocked</p></html>')],
  ])('count %s for the whole 10 minutes', async (_, make) => {
    operators = (url, init) => (url.includes('aena.es') ? make() : good(url, init));
    await show();
    await visit(61_000);
    await visit(DEFAULT_TTL_MS - 62_000);
    expect(calls('aena.es')).toHaveLength(3);
    await visit(1000);
    expect(calls('aena.es')).toHaveLength(6);
  });

  it('ask Aena nothing while the Flight Board was last heard as off', async () => {
    localStorage.setItem('xarxa_flight_board_off', '1');
    await restart();
    const { result } = await show();
    expect(calls('aena.es')).toHaveLength(0);
    expect(result.current).not.toHaveProperty('airport');
  });

  it('are not shown when "off" is heard while they are read', async () => {
    let finish;
    const waiting = new Promise((resolve) => { finish = resolve; });
    operators = (url, init) => (url.includes('aena.es') ? waiting.then(() => good(url, init)) : good(url, init));
    const { result } = await show();
    const { setFlightBoardOff } = await import('./flightBoardOff.js'); // as /api/flights does
    act(() => setFlightBoardOff(true));
    finish();
    await flush();
    expect(result.current.airport.notices).toBeNull();
    expect(saved().airport.notices).toBeNull();
    act(() => setFlightBoardOff(false));
  });
});

describe("Metrovalencia's notices when our server does not answer", () => {
  const check = () => flush(mod.POLL_MS);
  const metroCalls = () => ['fgv.es', 'ajax-no-wp', 'metrovalencia.es/es/avisos', 'metrovalencia.es/ca/avisos', 'metrovalencia.es/en/service'].map((p) => calls(p).length);
  const failing = (...parts) => (url, init) => (parts.some((p) => url.includes(p)) ? noServer() : good(url, init));
  const FGV = 'fgv.es';
  const ids = (entry) => entry.notices.map((n) => n.id);
  const fromFeed = (entry) => ids(entry).filter((id) => id.startsWith('metrovalencia-feed-'));
  const lifts = (entry) => entry.notices.filter((n) => n.kind === 'access');

  it('are read from FGV and metrovalencia.es with nothing saved: incidents, notices and lifts', async () => {
    const { result } = await show();
    const now = result.current.metrovalencia;
    expect(now.checkedAt).toBe(at());
    expect(now).not.toHaveProperty('partial');
    expect(fromFeed(now).length).toBeGreaterThan(0);
    expect(ids(now).some((id) => id.startsWith('metrovalencia-alert-'))).toBe(true);
    expect(lifts(now)).toHaveLength(1);
  });

  it('are the same as the server gives for the same source texts, repeats merged', async () => {
    const handler = createServiceStatus({ fetch: (url, init) => good(String(url), init), now: () => NOW, sources: [metrovalenciaFeed, metrovalenciaAlerts, metrovalenciaPage] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    const { result } = await show();
    expect(JSON.parse(JSON.stringify(result.current.metrovalencia))).toEqual(networks.metrovalencia);
  });

  it('appear in one update once all three have answered, and hold up no other network', async () => {
    let finish;
    const waiting = new Promise((resolve) => { finish = resolve; });
    operators = (url, init) => (url === AJAX ? waiting.then(() => good(url, init)) : good(url, init));
    const { result } = await show();
    expect(result.current.metrovalencia).toEqual({ checkedAt: null, notices: null });
    expect(result.current.metrobus.notices).toHaveLength(6);
    expect(result.current.renfe.notices).toHaveLength(5);
    expect(result.current.airport.notices).toHaveLength(1);
    finish();
    await flush();
    expect(lifts(result.current.metrovalencia)).toHaveLength(1);
    expect(result.current.metrovalencia).not.toHaveProperty('partial');
  });

  it.each([['feed', [FGV]], ['home page list', ['ajax-no-wp']], ['lift page', ['avisos-e-', 'avisos-i-', 'service-updates']]])('are partial when the %s fails and was never read', async (_, urls) => {
    save(everySaved());
    operators = failing(...urls);
    const { result } = await show();
    expect(result.current.metrovalencia).toMatchObject({ checkedAt: at(), partial: true });
  });

  it('are partial also with no notice, so the network never reads as Normal', async () => {
    const empty = (url, init) => (url === AJAX ? ok(JSON.stringify({ htmlAlertasPrioritarias: '', htmlAlertas: '' })) : url.includes('/avisos') || url.includes('service-updates') ? ok(fixture('metrovalencia-empty.html')) : good(url, init));
    operators = (url, init) => (url.includes(FGV) ? noServer() : empty(url, init));
    const { result } = await show();
    expect(result.current.metrovalencia).toEqual({ checkedAt: at(), notices: [], partial: true });
  });

  it('keep the last read of a source that fails, with that read\'s own time', async () => {
    const { result } = await show();
    const first = result.current.metrovalencia;
    operators = failing(FGV);
    await check();
    await check(); // the lift page is read again
    expect(result.current.metrovalencia).toEqual(first);
    expect(metroCalls()[0]).toBe(9);
  });

  it('do not use the last read of a source once it is 60 minutes old', async () => {
    const { result } = await show();
    operators = failing(FGV);
    for (let i = 0; i < 11; i++) await check(); // 55 minutes
    expect(result.current.metrovalencia).not.toHaveProperty('partial');
    await check();
    expect(result.current.metrovalencia).toMatchObject({ checkedAt: at(), partial: true });
    expect(fromFeed(result.current.metrovalencia)).toEqual([]);
  });

  it('keep the saved notices when all three fail, also after they were read', async () => {
    operators = (url, init) => (isMetro(url) ? noServer() : good(url, init));
    save(everySaved());
    const before = saved().metrovalencia;
    const { result } = await show();
    expect(result.current.metrovalencia).toEqual(before);
    operators = good;
    await check();
    const read = result.current.metrovalencia;
    operators = noServer;
    await check();
    await check();
    expect(result.current.metrovalencia).toEqual(read);
  });

  it('ask for the lift page at most every 10 minutes, the feed and the home page list at each check', async () => {
    await show();
    await visit(60_000);
    expect(metroCalls()).toEqual([3, 3, 1, 1, 1]);
    await flush(mod.POLL_MS - 60_000);
    expect(metroCalls()).toEqual([6, 6, 1, 1, 1]);
    await check();
    expect(metroCalls()).toEqual([9, 9, 2, 2, 2]);
  });

  it('show a new incident at the next check, although the lift page is still the kept one', async () => {
    const { result } = await show();
    const before = fromFeed(result.current.metrovalencia);
    operators = (url, init) => (url.includes(FGV) ? ok(fixture('fgv-incidents.json').replaceAll('11913507', '42')) : good(url, init));
    await check();
    expect(fromFeed(result.current.metrovalencia)).not.toEqual(before);
    expect(fromFeed(result.current.metrovalencia)).toContain('metrovalencia-feed-42');
    expect(result.current.metrovalencia.checkedAt).toBe(at(5)); // the oldest part, the lift page
  });

  it('do not come back from before our server\'s answer, and a read from before it does not stand in for a failed one', async () => {
    const { result } = await show();
    const ours = { metrovalencia: old('ours', 0) };
    server = answer(ours);
    await visit(1000);
    server = noServer;
    operators = failing(FGV);
    await check(); // the lift page is still the one from before our answer
    expect(result.current.metrovalencia).toEqual(ours.metrovalencia);
    await check();
    expect(result.current.metrovalencia).toMatchObject({ checkedAt: at(1 / 60), partial: true }); // read a second ago
    expect(fromFeed(result.current.metrovalencia)).toEqual([]);
  });

  it('put nothing partial when the app is hidden before every request has started', async () => {
    save(everySaved());
    const before = saved().metrovalencia;
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    operators = (url, init) => {
      if (url === AJAX && init.body.includes('lang%3Den')) visibility.mockReturnValue('hidden'); // the last request before the lift page
      return good(url, init);
    };
    const { result } = await show();
    expect(metroCalls()).toEqual([3, 3, 0, 0, 0]);
    expect(result.current.metrovalencia).toEqual(before);
    visibility.mockRestore();
  });

  it('are tried again after a minute when the home page list is cut', async () => {
    operators = (url, init) => (url === AJAX ? ok(metro(url, init).slice(0, 2000)) : good(url, init));
    const { result } = await show();
    expect(result.current.metrovalencia.partial).toBe(true);
    operators = good;
    await visit(61_000);
    expect(metroCalls()[1]).toBe(6);
    expect(result.current.metrovalencia).not.toHaveProperty('partial');
  });
});

describe("EMT's notices when our server does not answer", () => {
  const emtCalls = () => calls('www.emtvalencia.es').map(([url]) => url);
  const settle = async () => { await flush(); await act(() => vi.dynamicImportSettled()); await flush(); };
  // The app with the EMT tab of the Service Status sheet: `language` while it is on screen, else null.
  const app = async (language = null) => {
    const r = renderHook((l) => { mod.useWantEmtNotices(l); return mod.useServiceStatus().networks; }, { initialProps: language });
    await settle();
    r.tab = async (l) => { r.rerender(l); await settle(); };
    return r;
  };
  const check = async () => { await flush(mod.POLL_MS); await settle(); };
  const back = async (ms) => { await visit(ms); await settle(); };
  const serving = (answerEmt) => (url, init) => (isEmt(url) ? answerEmt(url, init) : good(url, init));

  it('are read from one page when the EMT tab is opened, and saved', async () => {
    save({ ...everySaved(), emt: old('emt', 15) });
    const before = saved().emt;
    const r = await app();
    expect(r.result.current.emt).toEqual(before);
    await r.tab('es');
    expect(emtCalls()).toEqual(['https://www.emtvalencia.es/wp/estado-del-servicio/']);
    expect(r.result.current.emt.checkedAt).toBe(at());
    expect(r.result.current.emt.notices.length).toBeGreaterThan(1);
    expect(saved().emt).toEqual(r.result.current.emt);
  });

  it.each([['ca', 'https://www.emtvalencia.es/wp/ca/estat-del-servei/'], ['en', 'https://www.emtvalencia.es/wp/estado-del-servicio/']])('in an app set to %s come from %s', async (language, url) => {
    await app(language);
    expect(emtCalls()).toEqual([url]);
  });

  it.each(['es', 'ca'])('are the server\'s for the same page (%s), without the other language', async (language) => {
    const handler = createServiceStatus({ fetch: async (url) => new Response(emtPage(String(url))), now: () => NOW, sources: [emt] });
    const { networks } = await (await handler(new Request('https://xarxa.net/api/service-status'))).json();
    const r = await app(language);
    const mine = JSON.parse(JSON.stringify(r.result.current.emt));
    expect(mine.notices).toHaveLength(networks.emt.notices.length);
    for (const n of mine.notices) {
      const theirs = networks.emt.notices.find((o) => o.texts[language]?.link === n.link);
      // The server names a notice by its Spanish link, so a Valencian page alone gives its own.
      expect(n).toEqual({ ...theirs, id: language === 'es' ? theirs.id : n.link, texts: { [language]: theirs.texts[language] }, link: n.link });
    }
  });

  it('are not asked for while the tab was never opened', async () => {
    await app();
    await check();
    await check();
    expect(emtCalls()).toEqual([]);
  });

  it('are not asked for while our server answers, also on opening the tab', async () => {
    server = answer({ emt: old('ours', 30) });
    const r = await app();
    await r.tab('es');
    await check();
    expect(emtCalls()).toEqual([]);
  });

  it.each([['the website', false, '/'], ['a device with ?directRead=0', true, '/?directRead=0']])('are never asked for by %s', async (_, native, path) => {
    cap.native = native;
    window.history.replaceState(null, '', path);
    server = () => Promise.resolve({ ok: false, status: 503, json: async () => ({}), text: async () => '' });
    await app('es');
    expect(emtCalls()).toEqual([]);
  });

  it('wait for the first check of our server to fail when the tab is open before it ended', async () => {
    let fail;
    server = () => new Promise((_, reject) => { fail = reject; });
    const r = await app('es');
    expect(emtCalls()).toEqual([]);
    fail(new TypeError('no'));
    await settle();
    expect(emtCalls()).toHaveLength(1);
    expect(r.result.current.emt.checkedAt).toBe(at());
  });

  it('do not overwrite an answer our server gave while the page was on its way', async () => {
    let finish;
    operators = serving(() => new Promise((resolve) => { finish = resolve; }));
    const r = await app('es');
    server = answer({ emt: old('ours', 30) });
    await back(1000);
    finish(new Response(EMT.es));
    await settle();
    expect(r.result.current.emt.notices[0].id).toBe('ours');
  });

  it('are not asked for while the saved ones are under 10 minutes old, and are at the check after', async () => {
    save({ emt: old('saved', 4) });
    await app('es');
    await check();
    expect(emtCalls()).toEqual([]);
    await check();
    expect(emtCalls()).toHaveLength(1);
  });

  it('are read again at the ordinary check once 10 minutes have passed, while the tab stays open', async () => {
    const r = await app('es');
    await check();
    expect(emtCalls()).toHaveLength(1);
    await check();
    expect(emtCalls()).toHaveLength(2);
    expect(r.result.current.emt.checkedAt).toBe(at());
  });

  it('are read again after 10 minutes also when our server fails faster than the time before', async () => {
    const failsAfter = (ms) => () => new Promise((_, reject) => { setTimeout(() => reject(new TypeError('no')), ms); });
    server = failsAfter(500);
    await app('es');
    await flush(500);
    await settle();
    expect(emtCalls()).toHaveLength(1);
    server = failsAfter(100);
    await flush(2 * mod.POLL_MS - 500 + 100);
    await settle();
    expect(emtCalls()).toHaveLength(2);
  });

  it('are not asked for when the tab is left before the reader has loaded', async () => {
    const r = await app();
    r.rerender('es');
    r.rerender(null);
    await settle();
    expect(emtCalls()).toEqual([]);
  });

  it('are not asked for after the tab was left', async () => {
    const r = await app('es');
    await r.tab(null);
    await check();
    await check();
    expect(emtCalls()).toHaveLength(1);
  });

  it('are not downloaded again on returning to the tab within 10 minutes', async () => {
    const r = await app('es');
    await r.tab(null);
    await flush(60_000);
    await r.tab('ca');
    expect(emtCalls()).toHaveLength(1);
  });

  it.each([['gets no answer', noServer], ['gets a cut page', () => ok(`<!DOCTYPE html><html><body>${EMT.es}`)]])('keep what was shown when EMT %s, and may be asked again after a minute', async (_, fail) => {
    save(everySaved());
    const before = saved().emt;
    await flush(DEFAULT_TTL_MS);
    operators = serving(fail);
    const r = await app('es');
    expect(r.result.current.emt).toEqual(before);
    operators = good;
    await r.tab(null);
    await flush(59_000);
    await r.tab('es');
    expect(emtCalls()).toHaveLength(1);
    await r.tab(null);
    await flush(2000);
    await r.tab('es');
    expect(emtCalls()).toHaveLength(2);
    expect(r.result.current.emt.checkedAt).toBe(at());
  });

  it.each([[19_000, true], [21_000, false]])('that arrive after %i ms are taken: %s', async (ms, taken) => {
    operators = serving(() => new Promise((resolve) => { setTimeout(() => resolve(new Response(EMT.es)), ms); }));
    const native = AbortSignal.timeout;
    AbortSignal.timeout = undefined; // the fake clock runs only the readers' own timer
    try {
      const r = await app('es');
      await flush(22_000);
      expect(r.result.current.emt.notices !== null).toBe(taken);
    } finally { AbortSignal.timeout = native; }
  });

  it('say that a part is missing when a second page follows', async () => {
    operators = serving(() => ok(EMT.es.replace('class="paginacion-servicios">', 'class="paginacion-servicios"><a class="page-numbers">2</a>')));
    const r = await app('es');
    expect(r.result.current.emt.partial).toBe(true);
  });

  it('are not asked for while the app is hidden', async () => {
    save({ emt: old('saved', 5) });
    await app('es');
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await check();
    await check();
    expect(emtCalls()).toEqual([]);
    visibility.mockRestore();
  });
});
