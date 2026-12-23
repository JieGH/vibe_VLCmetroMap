import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createServiceStatus } from '../functions/service-status.js';

const feed = JSON.parse(fs.readFileSync(new URL('./fixtures/renfe-alerts.json', import.meta.url), 'utf8'));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const alert = (text, extra = {}) => ({ entity: [{ id: 'A1', alert: {
  activePeriod: [{ start: '1797706800' }],
  informedEntity: [{ routeId: '40T0002C1' }],
  descriptionText: { translation: [{ text, language: 'es' }] },
  ...extra,
} }] });

function setup(answer = () => json(feed)) {
  let t = Date.parse('2026-12-23T10:00:00Z');
  const fetch = vi.fn(async () => answer());
  const handler = createServiceStatus({ fetch, now: () => t });
  const get = async () => (await handler(new Request('https://xarxa.net/api/service-status'))).json();
  return { fetch, get, handler, advance: (ms) => { t += ms; } };
}

describe('service status route', () => {
  it('answers GET only, with CORS for the native apps', async () => {
    const { handler } = setup();
    const ok = await handler(new Request('https://xarxa.net/api/service-status'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await handler(new Request('https://xarxa.net/api/service-status', { method: 'POST' }))).status).toBe(405);
  });

  it('gives No data for the networks that are not read yet', async () => {
    const { get } = setup();
    const { networks } = await get();
    for (const k of ['metrovalencia', 'emt', 'metrobus']) expect(networks[k]).toEqual({ checkedAt: null, notices: null });
  });

  describe('Renfe', () => {
    it('keeps only Valencia alerts, one notice each, with unique lines', async () => {
      const { renfe } = (await setup().get()).networks;
      expect(renfe.checkedAt).toBe('2026-12-23T10:00:00.000Z');
      expect(renfe.notices.map(n => n.id)).toEqual(['AVISO_533459', 'AVISO_532985', 'AVISO_528724', 'AVISO_470390', 'AVISO_442947']);
      expect(renfe.notices[0].lines).toEqual(['C1']);
      expect(renfe.notices[1].lines).toEqual(['C1', 'C2']);
    });

    it('maps the two es texts to es and ca, and the time to ISO', async () => {
      const [n] = (await setup().get()).networks.renfe.notices;
      expect(n.kind).toBeNull();
      expect(n.start).toBe('2026-12-19T19:00:00.000Z');
      expect(n.end).toBeNull();
      expect(n.link).toBeNull();
      expect(n.texts.es.body).toMatch(/^En estos momentos Renfe no garantiza/);
      expect(n.texts.ca.body).toMatch(/^En estos moments Renfe no garantix/);
      expect(n.texts.es.title).toBe('En estos momentos Renfe no garantiza accesibilidad a la estación de Cullera para usuarios…');
    });

    it('ends the notice when the feed gives an end', async () => {
      const f = alert('Obras.', { activePeriod: [{ start: '1797706800', end: '1797793200' }] });
      const [n] = (await setup(() => json(f)).get()).networks.renfe.notices;
      expect(n.end).toBe('2026-12-20T19:00:00.000Z');
    });

    it('cuts a long first sentence at a word near 90 characters', async () => {
      const long = 'palabra '.repeat(30).trim() + '. Segunda frase.';
      const [n] = (await setup(() => json(alert(long))).get()).networks.renfe.notices;
      expect(n.texts.es.title.length).toBeLessThanOrEqual(91);
      expect(n.texts.es.title.length).toBeGreaterThan(80);
      expect(n.texts.es.title).toMatch(/palabra…$/);
    });

    it('turns a renfe.com address into an https link, and nothing else', async () => {
      const link = async (text) => (await setup(() => json(alert(text))).get()).networks.renfe.notices[0].link;
      expect(await link('Más en www.renfe.com/es/es/cercanias.')).toBe('https://www.renfe.com/es/es/cercanias');
      expect(await link('Más en http://renfe.com/x')).toBe('https://renfe.com/x');
      expect(await link('Más en renfe.com.evil.com/x')).toBeNull();
      expect(await link('Más en evilrenfe.com')).toBeNull();
      expect(await link('Escribe a atencion@renfe.com')).toBeNull();
    });

    it('keeps texts plain', async () => {
      const [n] = (await setup(() => json(alert('<b>Obras</b> en <a href="x">C1</a>.'))).get()).networks.renfe.notices;
      expect(n.texts.es.body).toBe('Obras en C1.');
    });

    it('answers [] for a valid feed with no Valencia alerts', async () => {
      const { renfe } = (await setup(() => json({ entity: [feed.entity[0]] })).get()).networks;
      expect(renfe.notices).toEqual([]);
      expect(renfe.checkedAt).not.toBeNull();
    });

    it.each([['an html page', () => new Response('<html>')], ['a wrong structure', () => json({ foo: 1 })], ['an error status', () => json(feed, 503)]])(
      'is No data for %s', async (_, answer) => {
        expect((await setup(answer).get()).networks.renfe).toEqual({ checkedAt: null, notices: null });
      });
  });

  describe('caching', () => {
    it('reads Renfe at most every 2 minutes', async () => {
      const { fetch, get, advance } = setup();
      await get(); await get();
      expect(fetch).toHaveBeenCalledTimes(1);
      advance(121_000);
      await get();
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('shares one read between simultaneous requests', async () => {
      const { fetch, get } = setup();
      await Promise.all([get(), get(), get()]);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('serves the last good answer with its own time after a failure, for 60 minutes', async () => {
      let fail = false;
      const { get, advance } = setup(() => (fail ? json({}, 500) : json(feed)));
      const first = (await get()).networks.renfe;
      fail = true;
      advance(121_000);
      expect((await get()).networks.renfe).toEqual(first);
      advance(57 * 60_000);
      expect((await get()).networks.renfe.checkedAt).toBe(first.checkedAt);
      advance(2 * 60_000);
      expect((await get()).networks.renfe).toEqual({ checkedAt: null, notices: null });
    });

    it('does not retry a failed read on every request', async () => {
      const { fetch, get, advance } = setup(() => json({}, 500));
      await get(); await get();
      expect(fetch).toHaveBeenCalledTimes(1);
      advance(121_000);
      await get();
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('survives a fetch that throws', async () => {
      const { get } = setup(() => { throw new Error('offline'); });
      expect((await get()).networks.renfe).toEqual({ checkedAt: null, notices: null });
    });
  });
});

// A stand-in for caches.default, shared by the handlers that stand for isolates.
const fakeCache = () => {
  const store = new Map();
  return {
    match: async (url) => (store.has(url) ? new Response(store.get(url)) : undefined),
    put: async (url, res) => { store.set(url, await res.text()); },
  };
};

describe('caching across isolates', () => {
  const T0 = Date.parse('2026-12-23T10:00:00Z');
  const isolate = (cache, fetch, clock) => createServiceStatus({ fetch, now: () => clock.t, cache });
  const call = (h, ctx) => h(new Request('https://xarxa.net/api/service-status'), ctx).then(r => r.json());

  it('two isolates sharing a cache read the source once per ttl', async () => {
    const cache = fakeCache(), clock = { t: T0 };
    const fetch = vi.fn(async () => json(feed));
    const [a, b] = [isolate(cache, fetch, clock), isolate(cache, fetch, clock)];
    const first = await call(a);
    expect(await call(b)).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(1);
    clock.t += 121_000;
    await call(b); await call(a);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a read that never ends does not block or break the next request, and its result lands through waitUntil', async () => {
    const cache = fakeCache(), clock = { t: T0 };
    let release;
    let slow = false;
    const fetch = vi.fn(async () => (slow ? new Promise(r => { release = () => r(json(feed)); }) : json(feed)));
    const [a, b] = [isolate(cache, fetch, clock), isolate(cache, fetch, clock)];
    const first = (await call(a)).networks.renfe;
    clock.t += 121_000;
    slow = true;
    const pending = []; // request 1 starts the read and is then abandoned
    call(a, { waitUntil: p => pending.push(p) });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect((await call(b)).networks.renfe).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(2);
    release();
    await Promise.all(pending);
    expect((await call(b)).networks.renfe.checkedAt).toBe(new Date(T0 + 121_000).toISOString());
  });

  it('answers when the cache throws', async () => {
    const cache = { match: async () => { throw new Error('down'); }, put: async () => { throw new Error('down'); } };
    const fetch = vi.fn(async () => json(feed));
    const h = isolate(cache, fetch, { t: T0 });
    expect((await call(h)).networks.renfe.notices).toHaveLength(5);
    await call(h);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the entry for at least the 60 minutes a good answer may be served', async () => {
    const put = vi.fn(async () => {});
    await call(isolate({ match: async () => undefined, put }, async () => json(feed), { t: T0 }));
    const maxAge = Number(/max-age=(\d+)/.exec(put.mock.calls.at(-1)[1].headers.get('Cache-Control'))[1]);
    expect(maxAge).toBeGreaterThanOrEqual(3600);
  });
});

describe('sources are independent', () => {
  it('one source throwing never affects the others', async () => {
    const sources = [
      { key: 'a', ttlMs: 1000, read: async () => { throw new Error('boom'); } },
      { key: 'b', ttlMs: 1000, read: async () => [] },
    ];
    const res = await createServiceStatus({ fetch: vi.fn(), sources })(new Request('https://x.dev/api/service-status'));
    const { networks } = await res.json();
    expect(networks.a).toEqual({ checkedAt: null, notices: null });
    expect(networks.b.notices).toEqual([]);
  });
});
