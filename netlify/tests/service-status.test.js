import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createServiceStatus, SOURCES } from '../functions/service-status.js';
import { renfe } from '../status-sources/renfe.js';
import { noticeKind } from '../../src/utils/operatorNotices.js';

// These tests are about the engine and Renfe: the other operators have their own test files, so here they are listed but not read.
const RENFE_ONLY = SOURCES.map(s => (s.key === 'renfe' ? s : { key: s.key, network: s.network }));

// The notice pages that Renfe's alerts link to are read with the same fetch: the caching tests count only the reads of the alerts.
const alertCalls = (f) => f.mock.calls.filter(([u]) => String(u).includes('gtfsrt'));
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
  const handler = createServiceStatus({ fetch, now: () => t, sources: RENFE_ONLY });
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

  it('says flightBoard: false while FLIGHT_BOARD_OFF is 1, and has no such field otherwise', async () => {
    const { get } = setup();
    expect(await get()).not.toHaveProperty('flightBoard');
    process.env.FLIGHT_BOARD_OFF = '1';
    try { expect((await get()).flightBoard).toBe(false); } finally { delete process.env.FLIGHT_BOARD_OFF; }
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

    // Real texts of 30 December 2026: they name a stopId and no route.
    const atStations = (...ids) => alert('Ascensor de la estación de Almenara, sentido Castelló de vía 2, se encuentra fuera de servicio. Disculpen las molestias.', { informedEntity: ids.map(stopId => ({ stopId })) });
    const renfeNotices = async (body) => (await setup(() => json(body)).get()).networks.renfe.notices;

    it('keeps a notice that names only a station of the València network, with its code and no lines', async () => {
      const [n] = await renfeNotices(atStations('65202', '18003'));
      expect(n.stops).toEqual(['65202']);
      expect(n.lines).toEqual([]);
    });

    it('drops a notice about another network’s station or route', async () => {
      expect(await renfeNotices(atStations('18003', '10200'))).toEqual([]);
      expect(await renfeNotices(alert('Obras.', { informedEntity: [{ routeId: '10T0001C1' }, { stopId: '18003' }] }))).toEqual([]);
    });

    it('joins the stations of two alerts with one text', async () => {
      const two = atStations('65202');
      two.entity.push({ ...atStations('69103').entity[0], id: 'A2' });
      const [n, ...rest] = await renfeNotices(two);
      expect(rest).toEqual([]);
      expect(n.stops).toEqual(['65202', '69103']);
    });

    it('turns a renfe.com address into an https link, and nothing else', async () => {
      const link = async (text) => (await setup(() => json(alert(text))).get()).networks.renfe.notices[0].link;
      expect(await link('Más en www.renfe.com/es/es/cercanias.')).toBe('https://www.renfe.com/es/es/cercanias');
      expect(await link('Más en http://renfe.com/x')).toBe('https://renfe.com/x');
      expect(await link('Más en renfe.com.evil.com/x')).toBeNull();
      expect(await link('Más en evilrenfe.com')).toBeNull();
      expect(await link('Más en https://evil.com/renfe.com')).toBeNull();
      expect(await link('Más en evil.com/renfe.com')).toBeNull();
      expect(await link('Escribe a atencion@renfe.com')).toBeNull();
    });

    it('takes the lines from the end of the route id only', async () => {
      const lines = async (routes) => (await setup(() => json(alert('Obras.', { informedEntity: routes.map(routeId => ({ routeId })) }))).get()).networks.renfe.notices[0].lines;
      expect(await lines(['40T0016C6', '40T0015C6', '40T0002C1'])).toEqual(['C6', 'C1']);
      expect(await lines(['40T0005'])).toEqual([]);
    });

    it('drops a leading line label from the title, and keeps the body whole', async () => {
      const text = 'Línea C6. Tren con salida a las 09:20h de València Nord con destino Castelló, circula con retraso. Incidencia operativa.';
      const [n] = (await setup(() => json(alert(text))).get()).networks.renfe.notices;
      expect(n.texts.es.title).toBe('Tren con salida a las 09:20h de València Nord con destino Castelló, circula con retraso.');
      expect(n.texts.es.body).toBe(text);
      for (const label of ['#Línea C3. ', 'Línia C6. ']) {
        const [m] = (await setup(() => json(alert(`${label}Entran en vigor nuevos horarios.`))).get()).networks.renfe.notices;
        expect(m.texts.es.title).toBe('Entran en vigor nuevos horarios.');
      }
    });

    it('cuts a first sentence without spaces at 90 too', async () => {
      const [n] = (await setup(() => json(alert('x'.repeat(200)))).get()).networks.renfe.notices;
      expect(n.texts.es.title).toBe('x'.repeat(90) + '…');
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
      expect(alertCalls(fetch)).toHaveLength(1);
      advance(121_000);
      await get();
      expect(alertCalls(fetch)).toHaveLength(2);
    });

    it('a second simultaneous visitor on a cold start reads for itself and gets the notices, not No data', async () => {
      const { fetch, get } = setup();
      const all = await Promise.all([get(), get(), get()]);
      for (const { networks } of all) expect(networks.renfe.notices).toHaveLength(5);
      expect(alertCalls(fetch).length).toBeLessThanOrEqual(3);
    });

    it('after a finished failure the next requests wait for the ttl, even simultaneous ones', async () => {
      const { fetch, get } = setup(() => json({}, 500));
      await get();
      await Promise.all([get(), get()]);
      expect(alertCalls(fetch)).toHaveLength(1);
    });

    it('is sent with no-store while a network that has a source shows No data, and cacheable when all answered', async () => {
      const cc = async (answer) => (await setup(answer).handler(new Request('https://xarxa.net/api/service-status'))).headers.get('Cache-Control');
      expect(await cc(() => json({}, 500))).toBe('no-store');
      expect(await cc(() => json(feed))).toBe('public, max-age=60');
    });

    it('reads a source that sets no ttl at most every 10 minutes', async () => {
      let t = 0;
      const read = vi.fn(async () => []);
      const h = createServiceStatus({ fetch: vi.fn(), now: () => t, sources: [{ key: 'x', read }] });
      const get = () => h(new Request('https://xarxa.net/api/service-status'));
      await get(); t += 599_000; await get();
      expect(read).toHaveBeenCalledTimes(1);
      t += 2_000; await get();
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('a read that hangs cannot hold the answer past the time limit, and is logged', async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const h = createServiceStatus({ fetch: vi.fn(), sources: [{ key: 'slow', read: () => new Promise(() => {}) }] });
        const res = h(new Request('https://xarxa.net/api/service-status'));
        await vi.advanceTimersByTimeAsync(8000);
        expect((await (await res).json()).networks.slow).toEqual({ checkedAt: null, notices: null });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0].join(' ')).toMatch(/slow/);
      } finally { warn.mockRestore(); vi.useRealTimers(); }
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
      expect(alertCalls(fetch)).toHaveLength(1);
      advance(121_000);
      await get();
      expect(alertCalls(fetch)).toHaveLength(2);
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
  const isolate = (cache, fetch, clock) => createServiceStatus({ fetch, now: () => clock.t, cache, sources: RENFE_ONLY });
  const call = (h, ctx) => h(new Request('https://xarxa.net/api/service-status'), ctx).then(r => r.json());

  it('two isolates sharing a cache read the source once per ttl', async () => {
    const cache = fakeCache(), clock = { t: T0 };
    const fetch = vi.fn(async () => json(feed));
    const [a, b] = [isolate(cache, fetch, clock), isolate(cache, fetch, clock)];
    const first = await call(a);
    expect(await call(b)).toEqual(first);
    expect(alertCalls(fetch)).toHaveLength(1);
    clock.t += 121_000;
    await call(b); await call(a);
    expect(alertCalls(fetch)).toHaveLength(2);
  });

  it('a read that never ends does not block or break the next request, and its result lands through waitUntil', async () => {
    const cache = fakeCache(), clock = { t: T0 };
    let release;
    let slow = false;
    const fetch = vi.fn(async (url) => (slow && String(url).includes('gtfsrt') ? new Promise(r => { release = () => r(json(feed)); }) : json(feed)));
    const [a, b] = [isolate(cache, fetch, clock), isolate(cache, fetch, clock)];
    const first = (await call(a)).networks.renfe;
    clock.t += 121_000;
    slow = true;
    const pending = []; // request 1 starts the read and is then abandoned
    call(a, { waitUntil: p => pending.push(p) });
    await vi.waitFor(() => expect(alertCalls(fetch)).toHaveLength(2));
    expect((await call(b)).networks.renfe).toEqual(first);
    expect(alertCalls(fetch)).toHaveLength(2);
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
    expect(alertCalls(fetch)).toHaveLength(1);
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

describe('a network of several sources', () => {
  const ask = async (sources, now = () => 1e12) => (await (await createServiceStatus({ sources, now, cache: null })(new Request('http://x/api/service-status'))).json()).networks;
  const ok = (id, extra) => async () => (extra ? { notices: [{ id }], ...extra } : [{ id }]);
  const bad = async () => { throw new Error('down'); };

  it('answers them together, with the date the operator gives', async () => {
    const { n } = await ask([{ key: 'a', network: 'n', read: ok(1) }, { key: 'b', network: 'n', read: ok(2, { updatedAt: '2026-12-22' }) }]);
    expect(n).toEqual({ checkedAt: new Date(1e12).toISOString(), notices: [{ id: 1 }, { id: 2 }], updatedAt: '2026-12-22' });
  });
  it('says partial when one part cannot be read, and No data when none can', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nets = await ask([{ key: 'a', network: 'n', read: ok(1) }, { key: 'b', network: 'n', read: bad }, { key: 'c', read: bad }]);
    expect(nets.n).toMatchObject({ notices: [{ id: 1 }], partial: true });
    expect(nets.c).toEqual({ checkedAt: null, notices: null });
  });
});

describe('Renfe notice pages', () => {
  const page = (n) => fs.readFileSync(new URL(`./fixtures/renfe-page-${n}.html`, import.meta.url), 'utf8');
  const C5 = 'https://www.renfe.com/es/es/grupo-renfe/comunicacion/renfe-al-dia/avisos/plan-alternativo-carretera-zaragoza-teruel-sagunto-valencia-obras';
  const C3 = 'https://grupo.renfe.com/es/es/sala-de-prensa/noticias/2025/12/plan-transporte-c3-valencia';
  const read = async (pages) => {
    const fetch = vi.fn(async (url) => (String(url).includes('gtfsrt') ? json(feed) : pages[url] instanceof Error ? Promise.reject(pages[url]) : new Response(pages[url] ?? 'x', { status: pages[url] === undefined ? 404 : 200 })));
    return { fetch, notices: await renfe.read(fetch) };
  };
  const byLink = (notices, link) => notices.find(n => n.link === link);

  it('adds the reason from the linked page to the Spanish body, and drops "Más información: <url>"', async () => {
    const { notices } = await read({ [C5]: page('c5'), [C3]: page('c3') });
    const c5 = byLink(notices, C5);
    expect(c5.texts.es.body).toMatch(/^SERVICIO POR AUTOBÚS C-5: Plan alternativo de transporte por carretera\. Renfe ha diseñado un Plan Alternativo/);
    expect(c5.texts.es.body.match(/Plan alternativo/gi)).toHaveLength(2); // the heading is not repeated
    expect(c5.texts.es.body).not.toMatch(/Desde el 17 de febrero de 2025\. Renfe/);
    expect(c5.texts.es.body).not.toMatch(/Más información|https?:/);
    expect(c5.texts.es.body.length).toBeLessThanOrEqual(600);
    expect(c5.texts.es.body).toMatch(/…$/);
    expect(c5.texts.es.title).toBe('SERVICIO POR AUTOBÚS C-5: Plan alternativo de transporte por carretera.');
    expect(c5.texts.ca.body).toMatch(/Més informació: https:/); // Valencian is unchanged
    expect(byLink(notices, C3).texts.es.body).toMatch(/Línea C3, València-Buñol-Utiel: Renfe ha recuperado el servicio de tren/);
    expect(byLink(notices, C3).texts.es.body).not.toMatch(/Plan de transporte para los servicios/);
  });

  it('keeps both real notices a change with their page text', async () => {
    const { notices } = await read({ [C5]: page('c5'), [C3]: page('c3') });
    for (const link of [C5, C3]) expect(noticeKind(byLink(notices, link))).toBe('change');
  });

  it('reads each distinct link once, with a 3 s limit, and leaves a notice as it was when its page fails', async () => {
    const { fetch, notices } = await read({ [C5]: new Error('timeout'), [C3]: page('c3') });
    const pages = fetch.mock.calls.filter(([u]) => !String(u).includes('gtfsrt'));
    expect(pages.map(([u]) => u).sort()).toEqual([C3, C5].sort()); // the feed's other links are not notice pages
    expect(pages.every(([, init]) => init.signal instanceof AbortSignal)).toBe(true);
    expect(byLink(notices, C5).texts.es.body).toMatch(/Más información: https:/);
    expect(byLink(notices, C3).texts.es.body).not.toMatch(/Más información/);
  });

  it('gives nothing for a page that does not exist or answers an error', async () => {
    const gone = '<wrg-richtext><div class="wrg-richtext"><h1>Esta página no existe</h1><p>Vuelve al inicio</p></div></wrg-richtext>';
    const { notices } = await read({ [C5]: gone }); // C3 is a 404
    for (const link of [C5, C3]) expect(byLink(notices, link).texts.es.body).toMatch(/Más información: https:/);
  });
});

describe('a network that repeats itself', () => {
  const ask = async (notices, extra = {}) => (await (await createServiceStatus({ sources: [{ key: 'a', network: 'n', read: async () => notices }], cache: null, ...extra })(new Request('http://x/api/service-status'))).json()).networks.n.notices;
  const n = (id, es, lines = [], texts) => ({ id, lines, texts: texts ?? { es: { title: es, body: '' } } });

  // The real Alameda text of 30 December 2026 (#495): the feed's two lines and the home page's one for both, long enough to have a cut title.
  const ALAMEDA = 'Por trabajos de reparación en el andén, los trenes con destino Marítim circulan por la vía 2 en la estación de Alameda.';
  const cut = { es: { title: `${ALAMEDA.slice(0, 89)}…`, body: ALAMEDA } };

  it('makes one notice of one text, with the lines joined in line order', async () => {
    const out = await ask([n('l5', null, ['5'], cut), n('l7', null, ['7'], cut), n('home', null, ['5', '7'], cut), n('l10', null, ['10'], cut), n('l2', null, ['2'], cut)]);
    expect(out.map(x => [x.id, x.lines])).toEqual([['l5', ['2', '5', '7', '10']]]);
  });

  it('counts a repeat that differs only in the title cut, whitespace or accents as the same text', async () => {
    const out = await ask([n('a', null, ['5'], cut), n('b', null, ['7'], { es: { title: ALAMEDA.replace('andén', 'anden').replace(' 2 ', '  2 '), body: '' } })]);
    expect(out.map(x => [x.id, x.lines])).toEqual([['a', ['5', '7']]]);
  });

  it('keeps the more serious kind', async () => {
    const out = await ask([{ ...n('page', 'Corte', ['3']), kind: null }, { ...n('feed', 'Corte', ['4']), kind: 'disruption' }]);
    expect(out).toMatchObject([{ id: 'page', kind: 'disruption', lines: ['3', '4'] }]);
  });

  it('never loses a disruption said in one language, in either order', async () => {
    const platform = { title: ALAMEDA, body: '' };
    const a = { id: 'a', kind: 'disruption', lines: ['5'], texts: { es: platform } };
    const b = { id: 'b', kind: 'disruption', lines: ['7'], texts: { es: platform, ca: { title: 'Els trens circulen amb retard.', body: '' } } };
    for (const list of [[a, b], [b, a]]) expect((await ask(list)).map(noticeKind)).toEqual(['disruption']);
  });

  it('keeps notices with other dates apart', async () => {
    const out = await ask([n('a', 'Obras', ['3']), { ...n('b', 'Obras', ['3']), start: '2027-01-01T00:00:00Z' }, { ...n('c', 'Obras', ['3']), end: '2027-01-02T00:00:00Z' }]);
    expect(out.map(x => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps two lifts of one station that differ in the body, and notices without Spanish apart', async () => {
    const lift = (id, body) => n(id, null, ['1'], { es: { title: 'Aragó: Avería en ascensor', body } });
    const ca = (id, title) => n(id, null, [], { ca: { title, body: '' } });
    const out = await ask([lift('a', 'Andén 1'), lift('b', 'Andén 2'), ca('c', 'Un'), ca('d', 'Dos'), ca('e', 'Un')]);
    expect(out.map(x => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps a notice with no text', async () => {
    expect(await ask([{ id: 1 }, { id: 2 }])).toHaveLength(2);
  });
});

describe('the airport network and the Flight Board off switch', () => {
  const airport = { key: 'airport-x', network: 'airport', read: vi.fn(async () => []) };
  const ask = async () => (await createServiceStatus({ sources: [{ key: 'a', network: 'n', read: async () => [] }, airport], cache: null })(new Request('http://x/api/service-status'))).json();

  it('is a network of the answer, and neither it nor the read of Aena exists while FLIGHT_BOARD_OFF is 1', async () => {
    expect(Object.keys((await ask()).networks)).toEqual(['n', 'airport']);
    airport.read.mockClear();
    process.env.FLIGHT_BOARD_OFF = '1';
    try {
      const off = await ask();
      expect(Object.keys(off.networks)).toEqual(['n']);
      expect(off.flightBoard).toBe(false);
      expect(airport.read).not.toHaveBeenCalled();
    } finally { delete process.env.FLIGHT_BOARD_OFF; }
  });

  it('orders the sources of Metrovalencia feed, home page list, lift page, and has two sources for the airport', () => {
    expect(SOURCES.filter(s => s.network === 'metrovalencia').map(s => s.key)).toEqual(['metrovalencia-feed', 'metrovalencia-alerts', 'metrovalencia-page']);
    expect(SOURCES.filter(s => s.network === 'airport').map(s => s.key)).toEqual(['airport-notices', 'airport-flights']);
  });
});
