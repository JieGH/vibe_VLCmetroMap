import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { memoryD1 } from '../../server/usage/memoryD1.js';

// Fresh limiter state per test: the counters live in module scope.
let telemetry, feedback, logEvent;
beforeEach(async () => {
  vi.resetModules();
  ({ default: telemetry } = await import('../functions/telemetry.js'));
  ({ default: feedback } = await import('../functions/feedback.js'));
  ({ logEvent } = await import('../../server/usage/usageLog.js'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const IP = '85.50.12.34';
const SESSION = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const post = (url, body, ip = IP) => new Request(`https://xarxa.net${url}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'user-agent': UA, 'cf-connecting-ip': ip, 'cf-ipcountry': 'ES', 'cf-ipcity': 'Valencia' },
  body: JSON.stringify(body),
});
const tele = (body, env, ctx, ip) => telemetry(post('/api/telemetry', body, ip), env, ctx);
const info = { ip: IP, country: 'ES', city: 'Valencia' };
const NOW = Date.parse('2026-12-23T10:00:00Z');

const route = {
  type: 'route', stage: 'opened', session: SESSION, platform: 'Web Desktop', language: 'es-ES', appVersion: '1.26.0',
  origin: { name: 'Calle Colón 5', kind: 'address', coordinates: [-0.3712, 39.4698] },
  destination: { name: 'Plaza del Ayuntamiento 1', kind: 'address', coordinates: [-0.3774, 39.4699] },
  totalMin: 21, transfers: 1, walkMetres: 640,
  legs: [
    { type: 'walk', metres: 300, from: 'Calle Colón 5', to: 'Xàtiva' },
    { type: 'ride', mode: 'metro', lines: ['3', '5'], from: 'Xàtiva', to: 'Àngel Guimerà' },
    { type: 'ride', mode: 'emt', lines: ['70'], from: 'Àngel Guimerà', to: 'Pl. Ajuntament' },
    { type: 'walk', metres: 340, from: 'Pl. Ajuntament', to: 'Plaza del Ayuntamiento 1' },
  ],
};

describe('day', () => {
  const dayAt = async (iso) => {
    const USAGE_DB = memoryD1();
    await logEvent({ env: { USAGE_DB }, clientInfo: info, data: { type: 'user_visit' }, now: Date.parse(iso) });
    return USAGE_DB.rows()[0];
  };
  it.each([
    ['2026-07-15T21:59:59Z', '2026-07-15'], // 23:59:59 in Valencia (UTC+2)
    ['2026-07-15T22:00:00Z', '2026-07-16'],
    ['2026-12-23T22:59:59Z', '2026-12-23'], // 23:59:59 in Valencia (UTC+1)
    ['2026-12-23T23:00:00Z', '2026-12-24'],
  ])('is the Madrid date of %s: %s', async (iso, day) => {
    const row = await dayAt(iso);
    expect(row.day).toBe(day);
    expect(row.at).toBe(new Date(iso).toISOString());
  });
});

describe('rows', () => {
  const store = async (data, now = NOW) => {
    const USAGE_DB = memoryD1();
    await logEvent({ env: { USAGE_DB }, clientInfo: info, data, now });
    return USAGE_DB.rows();
  };

  it('keep a visit as the mode only', async () => {
    const [row] = await store({ type: 'user_visit', session: SESSION, platform: 'Web Desktop', language: 'es-ES', appVersion: '1.26.0', mode: 'dashboard',
      path: '/?x=1', referrer: 'https://example.org/', screen: '390x844', timezone: 'Europe/Madrid', userAgent: UA, station: 'Empalme' });
    expect(row).toMatchObject({ type: 'user_visit', session: SESSION, platform: 'Web Desktop', lang: 'es-ES', version: '1.26.0', country: 'ES', city: 'Valencia', name: null });
    expect(JSON.parse(row.detail)).toEqual({ mode: 'dashboard' });
    expect(JSON.stringify(row)).not.toMatch(/example\.org|390x844|Europe\/Madrid|iPhone|\/\?x=1/);
  });

  it('keep the station of a station access', async () => {
    const [row] = await store({ type: 'station_access', station: 'Empalme', lines: ['1'] });
    expect(row).toMatchObject({ type: 'station_access', name: 'Empalme', session: null });
  });

  it('round a pin to 3 decimals on the server', async () => {
    const [row] = await store({ type: 'map_pin', coordinates: [-0.376288, 39.469907] });
    expect(JSON.parse(row.detail)).toEqual({ lat: 39.47, lng: -0.376 });
  });

  it('keep a route as stops, modes, lines and minutes, with no address or end coordinates', async () => {
    const [row] = await store(route);
    expect(row.name).toBe('Xàtiva → Pl. Ajuntament');
    expect(JSON.parse(row.detail)).toEqual({
      stage: 'opened', totalMin: 21, transfers: 1, walkMetres: 640,
      legs: [
        { type: 'walk', metres: 300 },
        { type: 'ride', mode: 'metro', lines: ['3', '5'], from: 'Xàtiva', to: 'Àngel Guimerà' },
        { type: 'ride', mode: 'emt', lines: ['70'], from: 'Àngel Guimerà', to: 'Pl. Ajuntament' },
        { type: 'walk', metres: 340 },
      ],
    });
    expect(JSON.stringify(row)).not.toMatch(/Colón|Ayuntamiento 1|39\.4698|-0\.3712|origin|destination/);
  });

  it('give a walk-only route no name, and always keep detail valid JSON when legs are many and long', async () => {
    const [walk] = await store({ ...route, legs: [{ type: 'walk', metres: 50, from: 'a', to: 'b' }] });
    expect(walk.name).toBeNull();
    const legs = Array.from({ length: 80 }, () => ({ type: 'ride', mode: 'x'.repeat(500), lines: Array(40).fill('L'.repeat(100)), from: 'f'.repeat(500), to: 't'.repeat(500) }));
    const [long] = await store({ ...route, legs });
    const detail = JSON.parse(long.detail);
    expect(detail.legs).toHaveLength(10);
    expect(detail.legs[0].from).toHaveLength(60);
    expect(detail.legs[0].lines).toHaveLength(6);
    expect(long.name.length).toBeLessThanOrEqual(130);
  });

  it('keep an incident as its text and source, with no url, stack or query string', async () => {
    const [row] = await store({ type: 'incident', error: 'e'.repeat(500), source: 'https://xarxa.net/assets/app.js?token=abc:10:5', url: 'https://xarxa.net/?q=secret', stack: 'at secret' });
    expect(row.name).toHaveLength(200);
    expect(JSON.parse(row.detail)).toEqual({ source: 'https://xarxa.net/assets/app.js:10:5' });
    expect(JSON.stringify(row)).not.toMatch(/token|secret/);
  });

  it('keep personal data out of an incident: urls reduced to the origin, emails, IPs and coordinates redacted', async () => {
    const error = 'Geocoder failed https://geo.example.com/search/Calle%20Colon%205/Valencia?lat=39.469907&lon=-0.376288#x for ana@example.com from 85.50.12.34 at 39.469907,-0.376288';
    const [row] = await store({ type: 'incident', error, source: 'https://xarxa.net/assets/app.js?q=Calle+Colon:10:5' });
    expect(row.name).toBe('Geocoder failed https://geo.example.com for [email] from [ip] at [coord],[coord]');
    expect(JSON.parse(row.detail)).toEqual({ source: 'https://xarxa.net/assets/app.js:10:5' });
    expect(JSON.stringify(row)).not.toMatch(/Colon|ana@|85\.50|39\.469|0\.376|lat=/);
    // Redacted before the cut, so a long text cannot leave half an address behind.
    const [cut] = await store({ type: 'incident', error: `${'x'.repeat(195)} 39.469907` });
    expect(cut.name).not.toMatch(/39|\.4/);
    const [plain] = await store({ type: 'incident', error: 'Cannot read properties of undefined (reading "map") v1.26.0', source: 'app.js:12:34' });
    expect(plain.name).toBe('Cannot read properties of undefined (reading "map") v1.26.0');
    expect(JSON.parse(plain.detail)).toEqual({ source: 'app.js:12:34' });
  });

  it('keep API trouble as the API and the failure class, and null a wrong type', async () => {
    const [row] = await store({ type: 'api_trouble', api: 'bus', kind: 'blocked', status: 403, recovered: false, downForMs: 'soon' });
    expect(row.name).toBe('bus');
    expect(JSON.parse(row.detail)).toEqual({ kind: 'blocked', status: 403, recovered: false, downForMs: null });
  });

  it('keep the text of a feedback and take language and version from its metadata, never the email', async () => {
    const [row] = await store({ type: 'feedback', message: 'm'.repeat(2000), email: 'someone@example.com',
      session: SESSION, metadata: { platform: 'iOS Native App', language: 'ca', appVersion: '1.26.0', userAgent: UA, screen: '1x1' } });
    expect(JSON.parse(row.detail).text).toHaveLength(1000);
    expect(row).toMatchObject({ platform: 'iOS Native App', lang: 'ca', version: '1.26.0', session: SESSION });
    expect(JSON.stringify(row)).not.toMatch(/someone@example|iPhone|1x1/);
  });

  it('keep a feature open as its feature and name, and an Unmet Need as its need and reason', async () => {
    const [open] = await store({ type: 'feature_open', feature: 'bus_stop', name: 'Colón'.repeat(40), session: SESSION, platform: 'Web Desktop' });
    expect(open).toMatchObject({ type: 'feature_open', session: SESSION });
    expect(open.name).toHaveLength(100);
    expect(JSON.parse(open.detail)).toEqual({ feature: 'bus_stop' });
    const [flight] = await store({ type: 'feature_open', feature: 'flight_board' });
    expect(flight.name).toBeNull();
    const [need] = await store({ type: 'unmet_need', need: 'no_journey', reason: 'no_stop_near' });
    expect(need.name).toBe('no_journey');
    expect(JSON.parse(need.detail)).toEqual({ reason: 'no_stop_near' });
    expect(JSON.parse((await store({ type: 'unmet_need', need: 'no_results', reason: 'my own words' }))[0].detail)).toEqual({ reason: null });
  });

  it('store nothing for a feature or need that is not on the lists', async () => {
    for (const feature of ['hacked', undefined, '__proto__', 'BUS_STOP', 7]) expect(await store({ type: 'feature_open', feature, name: 'x' })).toEqual([]);
    for (const need of ['hacked', undefined, '__proto__', 'No_Journey']) expect(await store({ type: 'unmet_need', need, reason: 'no_journey' })).toEqual([]);
  });

  it('store nothing for a missing or unknown type', async () => {
    for (const type of [undefined, 'x', '__proto__', 'constructor', 42, 'USER_VISIT']) expect(await store({ type })).toEqual([]);
  });

  it('cut long texts and accept a session only in the strict pattern', async () => {
    const [row] = await store({ type: 'station_access', station: 'S'.repeat(300), session: 'bad session!', platform: 'P'.repeat(300), language: 'l'.repeat(99), appVersion: 'v'.repeat(99) });
    expect(row.name).toHaveLength(100);
    expect(row.platform.length).toBeLessThanOrEqual(60);
    expect(row.lang.length).toBeLessThanOrEqual(20);
    expect(row.version.length).toBeLessThanOrEqual(40);
    expect(row.session).toBeNull();
    expect((await store({ type: 'station_access', station: 'a', session: 'x'.repeat(65) }))[0].session).toBeNull();
  });
});

describe('rate limit', () => {
  it('stores 200 per IP per 10 minutes, and 2000 over all IPs', async () => {
    const USAGE_DB = memoryD1();
    const one = (ip) => logEvent({ env: { USAGE_DB }, clientInfo: { ip }, data: { type: 'user_visit' }, now: NOW });
    for (let i = 0; i < 210; i++) await one('198.51.100.1');
    expect(USAGE_DB.rows()).toHaveLength(200);
    for (let i = 0; i < 2100; i++) await one(`203.0.113.${i % 250}.${Math.floor(i / 250)}`);
    expect(USAGE_DB.rows()).toHaveLength(2000);
  });
});

describe('through the handlers', () => {
  it('store the visit, station, pin, route, incident, trouble and feedback, and no IP, email or user agent', async () => {
    const USAGE_DB = memoryD1();
    const env = { USAGE_DB };
    const common = { session: SESSION, platform: 'Web Desktop', language: 'es-ES', appVersion: '1.26.0', userAgent: UA };
    await tele({ type: 'user_visit', ...common, screen: '390x844', path: '/', mode: 'map' }, env);
    await tele({ type: 'station_access', station: 'Empalme', ...common }, env);
    await tele({ type: 'map_pin', coordinates: [-0.376288, 39.469907], ...common }, env);
    await tele({ ...route, userAgent: UA }, env);
    await tele({ type: 'incident', error: 'boom', source: 'app.js:1:2', ...common }, env);
    await tele({ type: 'api_trouble', api: 'train', kind: 'blocked', status: 403, ...common }, env);
    const fb = await feedback(post('/api/feedback', { message: 'Great app!', email: 'user@example.com', session: SESSION,
      metadata: { platform: 'Web Browser', language: 'es', appVersion: '1.26.0', userAgent: UA } }), env);
    expect(fb.status).toBe(200);
    expect(USAGE_DB.rows().map((r) => r.type)).toEqual(['user_visit', 'station_access', 'map_pin', 'route', 'incident', 'api_trouble', 'feedback']);
    const stored = JSON.stringify(USAGE_DB.rows());
    expect(stored).not.toContain(IP);
    expect(stored).not.toContain('user@example.com');
    expect(stored).not.toMatch(/Mozilla|iPhone|AppleWebKit/);
  });

  it('store a feature open and an Unmet Need, answer ok with their type, and never call Telegram', async () => {
    const USAGE_DB = memoryD1();
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'live');
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const env = { USAGE_DB, TELEGRAM_BOT_TOKEN: 't', OWNER_CHAT_ID: '1' };
    const common = { session: SESSION, platform: 'Web Desktop', userAgent: UA };
    const open = await tele({ type: 'feature_open', feature: 'renfe_station', name: 'Cabanyal', query: 'calle secreta 5', coordinates: [-0.37, 39.47], ...common }, env);
    const need = await tele({ type: 'unmet_need', need: 'no_results', reason: null, query: 'calle secreta 5', ...common }, env);
    expect(await open.json()).toEqual({ ok: true, type: 'feature_open' });
    expect(await need.json()).toEqual({ ok: true, type: 'unmet_need' });
    expect(USAGE_DB.rows().map((r) => r.type)).toEqual(['feature_open', 'unmet_need']);
    expect(JSON.stringify(USAGE_DB.rows())).not.toMatch(/secreta|39\.47|Mozilla|iPhone/); // only the listed fields are kept
    // not for the owner's device, a bot or a noLog event either
    await tele({ type: 'feature_open', feature: 'search', isDev: true, ...common }, env);
    await tele({ type: 'feature_open', feature: 'search', noLog: true, ...common }, env);
    await tele({ type: 'feature_open', feature: 'search', ...common, userAgent: 'curl/8' }, env, undefined, '79.1.1.1');
    expect(USAGE_DB.rows()).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('store nothing for bots, developers, bad requests and a feedback that gets 429, and nothing for a body without type', async () => {
    const USAGE_DB = memoryD1();
    const env = { USAGE_DB };
    const bot = new Request('https://xarxa.net/api/telemetry', { method: 'POST', headers: { 'user-agent': 'Googlebot/2.1' }, body: JSON.stringify({ type: 'user_visit' }) });
    await telemetry(bot, env);
    vi.stubEnv('OWNER_IP_PREFIX', '203.0.113.');
    await tele({ type: 'user_visit' }, env, undefined, '203.0.113.1');
    await tele({ type: 'user_visit', isDev: true }, env);
    await tele({ type: 'api_trouble', api: 'bus', kind: 'blocked', isDev: true }, env);
    await tele({ type: 'api_trouble', api: 'nope', kind: 'blocked' }, env);
    expect((await tele({ type: 'map_pin', coordinates: [999, 0] }, env)).status).toBe(400);
    await tele({ platform: 'x' }, env);
    await tele({ type: 'hacked' }, env);
    const dev = { metadata: { userAgent: UA, platform: 'x' } };
    await feedback(post('/api/feedback', { message: 'dev', ...dev }, '127.0.0.1'), env);
    await feedback(post('/api/feedback', { message: 'bot', metadata: { userAgent: 'curl/8' } }), env);
    expect((await feedback(post('/api/feedback', { message: '   ' }), env)).status).toBe(400);
    expect(USAGE_DB.rows()).toEqual([]);
    for (let i = 0; i < 5; i++) await feedback(post('/api/feedback', { message: `ok ${i}`, ...dev }, '198.51.100.7'), env);
    expect((await feedback(post('/api/feedback', { message: 'six', ...dev }, '198.51.100.7'), env)).status).toBe(429);
    expect(USAGE_DB.rows()).toHaveLength(5);
  });

  it('store nothing for an event the client marks noLog, whatever its type, yet an incident still reaches Telegram', async () => {
    const USAGE_DB = memoryD1();
    const env = { USAGE_DB, TELEGRAM_BOT_TOKEN: 't', OWNER_CHAT_ID: '1', NODE_ENV: 'live' };
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'live');
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const common = { noLog: true, session: SESSION, platform: 'Web Desktop', userAgent: UA };
    await tele({ type: 'user_visit', ...common }, env);
    await tele({ type: 'station_access', station: 'Empalme', ...common }, env);
    await tele({ type: 'map_pin', coordinates: [-0.376288, 39.469907], ...common }, env);
    await tele({ ...route, ...common }, env);
    await tele({ type: 'incident', error: 'boom', source: 'app.js:1:2', ...common }, env);
    await tele({ type: 'api_trouble', api: 'train', kind: 'blocked', ...common }, env);
    await feedback(post('/api/feedback', { message: 'hi', noLog: true, metadata: { userAgent: UA, platform: 'x', language: 'ca' } }), env);
    expect(USAGE_DB.rows()).toEqual([]);
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes('telegram') && String(init.body).includes('boom'))).toBe(true);
  });

  it('store before the Telegram repeat limits, so a repeated pin is still counted', async () => {
    const USAGE_DB = memoryD1();
    for (let i = 0; i < 25; i++) await tele({ type: 'map_pin', coordinates: [-0.34, 39.48] }, { USAGE_DB });
    expect(USAGE_DB.rows()).toHaveLength(25);
  });

  it('use ctx.waitUntil when there is one, so a slow database does not delay the answer', async () => {
    let release;
    const slow = { prepare: () => ({ bind: () => ({ run: () => new Promise((resolve) => { release = resolve; }) }) }) };
    const waiting = [];
    const res = await tele({ type: 'user_visit' }, { USAGE_DB: slow }, { waitUntil: (p) => waiting.push(p) });
    expect(res.status).toBe(200);
    expect(waiting).toHaveLength(1);
    release({});
    await Promise.all(waiting);
  });
});

describe('a failing log changes nothing', () => {
  const syncThrow = { prepare: () => { throw new Error('boom'); } };
  const rejecting = { prepare: () => ({ bind: () => ({ run: () => Promise.reject(new Error('down')) }) }) };

  // Telegram is skipped under test by an env check, so lift it and catch the calls on a stubbed fetch.
  const run = async (USAGE_DB, withCtx) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VITEST', '');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const sent = [];
    vi.stubGlobal('fetch', async (url, init) => { sent.push([url, init.body]); return new Response('{}'); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { TELEGRAM_BOT_TOKEN: 'test-token', OWNER_CHAT_ID: '1', ...(USAGE_DB && { USAGE_DB }) };
    const ctx = withCtx ? { waitUntil: (p) => p } : undefined;
    const out = [];
    for (const body of [{ type: 'user_visit' }, { type: 'station_access', station: 'Empalme' }, { type: 'map_pin', coordinates: [-0.34, 39.48] }, route,
      { type: 'incident', error: 'boom' }, { type: 'api_trouble', api: 'bus', kind: 'blocked' }]) {
      const res = await tele(body, env, ctx, '198.51.100.20');
      out.push([res.status, await res.text()]);
    }
    const res = await feedback(post('/api/feedback', { message: 'hi', email: 'a@b.c', metadata: { userAgent: UA } }, '198.51.100.20'), env, ctx);
    out.push([res.status, await res.text()]);
    return { out, sent };
  };

  it('keeps the status, the body and the Telegram messages the same', async () => {
    const baseline = await run(undefined, false);
    expect(baseline.sent.length).toBeGreaterThan(6);
    for (const db of [undefined, syncThrow, rejecting]) {
      for (const withCtx of [false, true]) {
        vi.resetModules();
        ({ default: telemetry } = await import('../functions/telemetry.js'));
        ({ default: feedback } = await import('../functions/feedback.js'));
        const got = await run(db, withCtx);
        expect(got.out).toEqual(baseline.out);
        expect(got.sent).toEqual(baseline.sent);
      }
    }
  });
});
