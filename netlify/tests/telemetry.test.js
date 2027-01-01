import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import telemetryHandler, {
  formatVisitTelegramMessage,
  formatIncidentTelegramMessage,
  formatStationAccessTelegramMessage,
  formatApiTroubleTelegramMessage,
  isTroubleThrottled,
  formatMapPinTelegramMessage,
  formatRouteTelegramMessage,
} from '../functions/telemetry.js';
import { isBot, isDevRequest } from '../../server/usage/clientFilters.js';

// Invented examples of the owner's details; the real ones live only in the environment.
beforeEach(() => {
  vi.stubEnv('OWNER_IP_PREFIX', '203.0.113.');
  vi.stubEnv('OWNER_DEVICE', '111x222|Europe/Paris|fr-FR');
});
afterEach(() => vi.unstubAllEnvs());

describe('telemetry serverless function', () => {
  it('correctly classifies bots vs normal human user agents', () => {
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
    expect(isBot('curl/8.4.0')).toBe(true);
    expect(isBot('python-requests/2.31.0')).toBe(true);
    expect(isBot('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/119.0.0.0')).toBe(true);
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36')).toBe(false);
  });

  it('drops bot requests with filtered: bot without forwarding to Telegram', async () => {
    const req = new Request('https://xarxa.net/api/telemetry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'user-agent': 'Googlebot/2.1',
      },
      body: JSON.stringify({ type: 'user_visit' }),
    });

    const res = await telemetryHandler(req, { NODE_ENV: 'test' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.filtered).toBe('bot');
  });

  it('accepts normal user visit payload and formats Telegram message with station', async () => {
    const clientInfo = {
      ip: '85.50.12.34',
      city: 'Valencia',
      region: 'Valencian Community',
      country: 'ES',
    };
    const data = {
      platform: 'iOS Safari (Web)',
      station: 'Empalme',
      screen: '390x844',
      languages: 'es-ES, es',
      path: '/',
    };
    const html = formatVisitTelegramMessage({
      clientInfo,
      data,
      timestamp: '2026-10-25T20:20:00Z',
    });

    expect(html).toContain('Normal User Visit Detected');
    expect(html).not.toContain('85.50.12.34');
    expect(html).toContain('Valencia, Valencian Community, ES');
    expect(html).toContain('Valencia');
    expect(html).toContain('iOS Safari');
    expect(html).toContain('Empalme');
  });

  it('formats station access Telegram message with lines and zone', () => {
    const clientInfo = {
      ip: '85.50.12.34',
      city: 'Valencia',
      country: 'ES',
    };
    const data = {
      station: 'Xàtiva',
      lines: ['3', '5', '9'],
      zone: 'A',
      platform: 'Web Desktop',
    };
    const html = formatStationAccessTelegramMessage({
      clientInfo,
      data,
      timestamp: '2026-10-25T22:00:00Z',
    });

    expect(html).toContain('Station Accessed by User');
    expect(html).toContain('Xàtiva');
    expect(html).toContain('3, 5, 9');
    expect(html).toContain('Zone:</b> A');
  });

  it('handles station_access POST requests properly', async () => {
    const req = new Request('https://xarxa.net/api/telemetry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
      },
      body: JSON.stringify({
        type: 'station_access',
        station: 'Colón',
        lines: ['3', '7', '9'],
      }),
    });

    const res = await telemetryHandler(req, { NODE_ENV: 'test' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.type).toBe('station_access');
  });

  it('filters developer traffic by IP, isDev flag, and device fingerprint', async () => {
    // Exclude by author IP
    expect(isDevRequest({ ip: '203.0.113.128' }, {})).toBe(true);
    expect(isDevRequest({ ip: '203.0.113.200' }, {})).toBe(true);
    expect(isDevRequest({ ip: '127.0.0.1' }, {})).toBe(true);

    // Exclude by isDev flag
    expect(isDevRequest({ ip: '192.0.2.1' }, { isDev: true })).toBe(true);

    // Exclude by the owner's device (screen | timezone | language)
    const device = { screen: '111x222 (dpr: 3)', timezone: 'Europe/Paris', language: 'fr-FR' };
    expect(isDevRequest({ ip: '192.0.2.100' }, device)).toBe(true);

    // Normal user does not match, and neither does a device with one part different
    expect(isDevRequest({ ip: '85.50.12.34' }, { ...device, screen: '390x844 (dpr: 3)' })).toBe(false);
    expect(isDevRequest({ ip: '85.50.12.34' }, { ...device, timezone: 'Europe/Madrid' })).toBe(false);
    expect(isDevRequest({ ip: '85.50.12.34' }, { ...device, language: 'es-ES' })).toBe(false);

    // Telemetry handler drops dev requests with { ok: true, filtered: 'dev' }
    const devReq = new Request('https://xarxa.net/api/telemetry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
        'x-forwarded-for': '203.0.113.128',
      },
      body: JSON.stringify({
        type: 'user_visit',
        screen: '111x222 (dpr: 3)',
        timezone: 'Europe/Paris',
        language: 'fr-FR',
      }),
    });

    const res = await telemetryHandler(devReq, { NODE_ENV: 'test' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.filtered).toBe('dev');
  });

  it('matches nobody when the owner\'s details are unset, empty or incomplete', () => {
    const device = { screen: '111x222', timezone: 'Europe/Paris', language: 'fr-FR' };
    for (const [prefix, owner] of [[undefined, undefined], ['', ''], ['', '||'], ['', '111x222||'], ['', '|Europe/Paris|fr-FR']]) {
      vi.stubEnv('OWNER_IP_PREFIX', prefix);
      vi.stubEnv('OWNER_DEVICE', owner);
      expect(isDevRequest({ ip: '203.0.113.5' }, device)).toBe(false);
      expect(isDevRequest({ ip: '203.0.113.5' }, { screen: '', timezone: '', language: '' })).toBe(false);
      expect(isDevRequest({}, {})).toBe(false);
    }
  });

  it('formats major incident report with error stack trace', () => {
    const clientInfo = { ip: '192.0.2.1', country: 'ES' };
    const data = {
      error: 'Uncaught TypeError: MapLibre failed to compile shader',
      source: 'MapView.jsx:100',
      stack: 'Error: shader error\n  at MapView.jsx:100',
    };
    const html = formatIncidentTelegramMessage({
      clientInfo,
      data,
      timestamp: '2026-10-25T20:20:00Z',
    });

    expect(html).toContain('MAJOR INCIDENT REPORT');
    expect(html).toContain('MapLibre failed to compile shader');
    expect(html).toContain('MapView.jsx:100');
  });
});

describe('#144 api_trouble alerts', () => {
  const post = (body, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1') =>
    telemetryHandler(new Request('https://xarxa.net/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'user-agent': ua, 'x-nf-client-connection-ip': '203.0.113.128' },
      body: JSON.stringify(body),
    }), { NODE_ENV: 'test' });

  it('formats a refusal with the failure class and the request rate', () => {
    const html = formatApiTroubleTelegramMessage({
      clientInfo: { ip: '85.50.12.34', city: 'Valencia' },
      data: { api: 'bus', kind: 'blocked', status: 403, failuresInARow: 3, requestsLast10s: 14, requestsLast60s: 40, platform: 'iOS Native' },
      timestamp: '2026-10-29T10:00:00.000Z',
    });
    expect(html).toContain('EMT bus (SAE)');
    expect(html).toContain('REFUSED');
    expect(html).toContain('HTTP 403');
    expect(html).toContain('14 in 10 s, 40 in 60 s');
    expect(html).toContain('iOS Native');
  });

  it('formats rate limiting and recovery', () => {
    expect(formatApiTroubleTelegramMessage({ clientInfo: {}, data: { api: 'train', kind: 'rate-limited', status: 429 }, timestamp: 't' })).toContain('RATE-LIMITED');
    const rec = formatApiTroubleTelegramMessage({ clientInfo: {}, data: { api: 'bus', recovered: true, downForMs: 42000 }, timestamp: 't' });
    expect(rec).toContain('answering again');
    expect(rec).toContain('~42 s');
  });

  it('escapes anything the client sent', () => {
    const html = formatApiTroubleTelegramMessage({ clientInfo: {}, data: { api: 'bus', kind: 'blocked', platform: '<b>x</b>' }, timestamp: 't' });
    expect(html).not.toContain('<b>x</b>');
  });

  it('is delivered even from the owner\'s own device (the dev filter does not apply)', async () => {
    const res = await post({ type: 'api_trouble', api: 'train', kind: 'blocked', isDev: true });
    expect(await res.json()).toEqual({ ok: true, type: 'api_trouble' });
  });

  it('still drops bots, and ignores an unknown API', async () => {
    expect((await (await post({ type: 'api_trouble', api: 'bus', kind: 'blocked' }, 'curl/8.4.0')).json()).filtered).toBe('bot');
    expect((await (await post({ type: 'api_trouble', api: 'nope', kind: 'blocked' })).json()).throttled).toBe(true);
  });

  it('sends one alert per API and kind per 10 minutes', () => {
    expect(isTroubleThrottled('bus:test-kind', 1000)).toBe(false);
    expect(isTroubleThrottled('bus:test-kind', 1000 + 60_000)).toBe(true);
    expect(isTroubleThrottled('bus:test-kind', 1000 + 11 * 60_000)).toBe(false);
  });
});

describe('map_pin and route events', () => {
  const clientInfo = { ip: '85.50.12.34', city: 'Valencia', country: 'ES' };
  const post = (body, ip = '85.50.12.34') =>
    telemetryHandler(new Request('https://xarxa.net/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-nf-client-connection-ip': ip },
      body: JSON.stringify(body),
    }), { NODE_ENV: 'test' });
  const route = {
    type: 'route', stage: 'started', platform: 'iOS Native', totalMin: 12, transfers: 0, walkMetres: 150,
    origin: { name: 'Your location', kind: 'user', coordinates: [-0.344, 39.468] },
    destination: { name: '<i>Colón</i>', kind: 'station', coordinates: [-0.37, 39.47] },
    legs: [
      { type: 'walk', metres: 150, from: 'Your location', to: 'Ayora' },
      { type: 'ride', mode: 'metro', lines: ['5', '<7>'], from: 'Ayora', to: 'Colón' },
    ],
  };

  it('formats a pin with a map link and no IP address', () => {
    const html = formatMapPinTelegramMessage({ clientInfo, data: { coordinates: [-0.34165, 39.48086], platform: '<b>x</b>' }, timestamp: 't' });
    expect(html).toContain('https://www.google.com/maps?q=39.481,-0.342'); // an older app sends exact coordinates
    expect(html).toContain('Valencia, ES');
    expect(html).not.toContain('85.50.12.34');
    expect(html).not.toContain('<b>x</b>');
  });

  it('formats a route, escaped, one line per leg, with no IP address', () => {
    const html = formatRouteTelegramMessage({ clientInfo, data: route, timestamp: 't' });
    expect(html).toContain('Route Started');
    expect(html).toContain('Walk 150 m: Pin or address → Ayora');
    expect(html).not.toContain('Your location');
    expect(html).toContain('metro 5, &lt;7&gt;: Ayora → Colón');
    expect(html).toContain('&lt;i&gt;Colón');
    expect(html).toContain('q=39.468,-0.344');
    expect(html).not.toContain('85.50.12.34');
  });

  it('names only public stops: an address, pin or user place becomes "Pin or address", also in the legs', () => {
    const data = {
      ...route,
      origin: { name: 'Carrer de Colón 12, Valencia', kind: 'pin', coordinates: [-0.37012, 39.47012] },
      destination: { name: 'Sants Just i Pastor 103', kind: 'user', coordinates: [-0.34371, 39.46764] },
      legs: [
        { type: 'walk', metres: 90, from: 'Carrer de Colón 12, Valencia', to: 'Colón' },
        { type: 'ride', mode: 'metro', lines: ['5'], from: 'Colón', to: 'Ayora' },
        { type: 'walk', metres: 150, from: 'Ayora', to: 'Sants Just i Pastor 103' },
      ],
    };
    const html = formatRouteTelegramMessage({ clientInfo, data, timestamp: 't' });
    expect(html).not.toMatch(/Carrer de Colón 12|Sants Just i Pastor/);
    expect(html).toContain('<b>Pin or address</b> → <b>Pin or address</b>');
    expect(html).toContain('Walk 90 m: Pin or address → Colón');
    expect(html).toContain('Walk 150 m: Ayora → Pin or address');
    expect(html).toContain('q=39.47,-0.37');
    expect(html).not.toMatch(/012|764/);
  });

  it('keeps a hostile route under the Telegram limit', () => {
    const long = '&'.repeat(5000);
    const place = { name: long, coordinates: [-0.123456789012, 39.123456789012] };
    const html = formatRouteTelegramMessage({
      clientInfo,
      data: { stage: 'opened', platform: long, origin: place, destination: place, legs: Array(500).fill({ type: 'ride', mode: long, lines: Array(99).fill(long), from: long, to: long }) },
      timestamp: 't',
    });
    expect(html.length).toBeLessThan(4096);
  });

  it('accepts valid events and rejects invalid ones with 400', async () => {
    expect(await (await post({ type: 'map_pin', coordinates: [-0.34, 39.48] })).json()).toEqual({ ok: true, type: 'map_pin' });
    expect(await (await post(route)).json()).toEqual({ ok: true, type: 'route' });
    for (const coordinates of [undefined, [1], ['0', '0'], [181, 0], [0, 91], [null, null]]) {
      expect((await post({ type: 'map_pin', coordinates })).status).toBe(400);
    }
    expect((await post({ ...route, stage: 'other' })).status).toBe(400);
    expect((await post({ ...route, destination: { coordinates: [0, 999] } })).status).toBe(400);
  });

  it('limits each type to 20 per IP per 10 minutes, and never calls Telegram under test', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const pin = { type: 'map_pin', coordinates: [-0.34, 39.48] };
    for (let i = 0; i < 20; i += 1) expect((await (await post(pin, '198.51.100.9')).json()).type).toBe('map_pin');
    expect((await (await post(pin, '198.51.100.9')).json()).throttled).toBe(true);
    expect((await (await post(route, '198.51.100.9')).json()).type).toBe('route');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('no IP address, exact position or query string in Telegram (ADR-0029 decision 16)', () => {
  it('shows only the site of a referrer, only the frames of a stack, and stays short on hostile fields', () => {
    const visit = formatVisitTelegramMessage({ clientInfo: {}, data: { referrer: 'https://geo.es/search/Carrer%20Colon%205?q=x', station: 'x'.repeat(5000), languages: 'y'.repeat(5000) }, timestamp: 't' });
    expect(visit).toContain('https://geo.es');
    expect(visit).not.toContain('Colon');
    expect(visit.length).toBeLessThan(1000);
    const stack = 'Error: Failed https://geo.es/search/Carrer%20Colon%205\n    at f (https://xarxa.net/assets/app.js?v=1:10:5)\ng@https://xarxa.net/assets/b.js:2:7';
    const incident = formatIncidentTelegramMessage({ clientInfo: {}, data: { error: 'boom', stack }, timestamp: 't' });
    expect(incident).not.toContain('Colon');
    expect(incident).toContain('assets/app.js:10:5');
    expect(incident).toContain('assets/b.js:2:7');
  });
  const clientInfo = { ip: '85.50.12.34', city: 'Valencia', region: 'Valencian Community', country: 'ES' };

  it('leaves the IP address out of every message type and keeps the place', () => {
    const messages = [
      formatVisitTelegramMessage({ clientInfo, data: { platform: 'Web Desktop', path: '/' }, timestamp: 't' }),
      formatStationAccessTelegramMessage({ clientInfo, data: { station: 'Colón' }, timestamp: 't' }),
      formatIncidentTelegramMessage({ clientInfo, data: { error: 'x' }, timestamp: 't' }),
      formatApiTroubleTelegramMessage({ clientInfo, data: { api: 'bus', kind: 'blocked' }, timestamp: 't' }),
      formatApiTroubleTelegramMessage({ clientInfo, data: { api: 'bus', recovered: true, downForMs: 5000 }, timestamp: 't' }),
      formatMapPinTelegramMessage({ clientInfo, data: { coordinates: [-0.34, 39.48] }, timestamp: 't' }),
      formatRouteTelegramMessage({ clientInfo, data: { stage: 'opened', origin: { name: 'A', kind: 'station', coordinates: [0, 0] }, destination: { name: 'B', kind: 'station', coordinates: [0, 0] }, legs: [] }, timestamp: 't' }),
    ];
    for (const html of messages) {
      expect(html).not.toContain('85.50.12.34');
      expect(html).toContain('Valencia, Valencian Community, ES');
    }
  });

  it('rounds an old app\'s exact coordinates, and sendLocation too', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true });
    const env = { TELEGRAM_BOT_TOKEN: 't', OWNER_CHAT_ID: '1', NODE_ENV: 'production' };
    const saved = { VITEST: process.env.VITEST, NODE_ENV: process.env.NODE_ENV };
    delete process.env.VITEST;
    process.env.NODE_ENV = 'production'; // callTelegram does nothing under test
    try {
      await telemetryHandler(new Request('https://xarxa.net/api/telemetry', {
        method: 'POST',
        headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-nf-client-connection-ip': '198.51.100.77' },
        body: JSON.stringify({ type: 'map_pin', coordinates: [-0.341652345, 39.480861234], platform: 'x' }),
      }), env);
    } finally {
      process.env.VITEST = saved.VITEST;
      process.env.NODE_ENV = saved.NODE_ENV;
    }
    const bodies = fetchSpy.mock.calls.map((c) => c[1].body);
    expect(bodies).toHaveLength(2);
    expect(bodies.join('')).not.toMatch(/341652|480861|198\.51\.100\.77/);
    expect(JSON.parse(bodies[1])).toMatchObject({ latitude: 39.481, longitude: -0.342 });
    fetchSpy.mockRestore();
  });

  it('sends the pathname and mode of a page, never its query string', () => {
    const html = formatVisitTelegramMessage({ clientInfo, data: { path: '/?mode=dashboard&q=Carrer+Colon&lat=39.4701', mode: 'dashboard' }, timestamp: 't' });
    expect(html).toContain('<code>/ (dashboard)</code>');
    expect(html).not.toMatch(/Colon|39\.4701/);
    const incident = formatIncidentTelegramMessage({ clientInfo, data: { error: 'x', url: 'https://xarxa.net/?q=Calle+Mayor#pin', mode: 'map' }, timestamp: 't' });
    expect(incident).toContain('https://xarxa.net/ (map)');
    expect(incident).not.toContain('Mayor');
  });

  it('redacts an incident: emails, IPs and coordinates go, file:line:col stays', () => {
    const html = formatIncidentTelegramMessage({
      clientInfo,
      data: {
        error: 'Failed for ana@example.com at 192.0.2.7 near 39.470123,-0.370456 via https://geo.example/find?q=Calle+Mayor',
        source: 'https://xarxa.net/assets/index-ab12.js?v=1.234567:120:15',
        stack: 'Error: boom for ana@example.com\n    at f (https://xarxa.net/assets/index-ab12.js?v=1.234567:120:15)\n    at g (https://xarxa.net/node_modules/@scope/pkg/x.js:7:9)',
      },
      timestamp: 't',
    });
    expect(html).not.toMatch(/ana@example|192\.0\.2\.7|39\.470123|Calle|1\.234567/);
    expect(html).toContain('https://geo.example');
    expect(html).toContain('index-ab12.js:120:15');
    expect(html).toContain('@scope/pkg/x.js:7:9');
  });
});
