import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isNormalUserEnvironment,
  isDeveloperClient,
  reportNormalUserVisit,
  reportStationAccess,
  reportIncident,
  reportMapPin,
  reportRoute,
  reportApiTrouble,
  getSessionId,
} from './telemetry';

describe('telemetry utility', () => {
  let mockSessionStore;
  let mockSessionStorage;
  let mockLocalStore;
  let mockLocalStorage;

  beforeEach(() => {
    mockSessionStore = {};
    mockSessionStorage = {
      getItem: vi.fn((k) => mockSessionStore[k] ?? null),
      setItem: vi.fn((k, v) => {
        mockSessionStore[k] = String(v);
      }),
    };
    mockLocalStore = {};
    mockLocalStorage = {
      getItem: vi.fn((k) => mockLocalStore[k] ?? null),
      setItem: vi.fn((k, v) => {
        mockLocalStore[k] = String(v);
      }),
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const setupWindow = ({
    webdriver = false,
    ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
    screenWidth = 390,
    screenHeight = 844,
    languages = ['es-ES', 'es'],
    search = '',
    hash = '',
    hostname = 'xarxa.net',
    timezone = 'Europe/Madrid',
  } = {}) => {
    vi.stubGlobal('navigator', {
      webdriver,
      userAgent: ua,
      language: languages[0],
      languages,
    });
    vi.stubGlobal('window', {
      screen: { width: screenWidth, height: screenHeight },
      innerWidth: screenWidth,
      innerHeight: screenHeight,
      sessionStorage: mockSessionStorage,
      localStorage: mockLocalStorage,
      location: { pathname: '/', search, hash, hostname },
    });
    vi.stubGlobal('document', {
      referrer: '',
    });
    vi.stubGlobal('Intl', {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: timezone }),
      }),
    });
  };

  it('detects automated bot or headless environment correctly', () => {
    // Normal environment
    setupWindow();
    expect(isNormalUserEnvironment()).toBe(true);

    // Bot via webdriver
    setupWindow({ webdriver: true });
    expect(isNormalUserEnvironment()).toBe(false);

    // Bot via User-Agent
    setupWindow({ ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
    expect(isNormalUserEnvironment()).toBe(false);

    // Bot via missing screen dimensions
    setupWindow({ screenWidth: 0, screenHeight: 0 });
    expect(isNormalUserEnvironment()).toBe(false);
  });

  it('identifies developer client via query param, localStorage, localhost, or fingerprint', () => {
    // Normal user
    setupWindow({ screenWidth: 390, screenHeight: 844, languages: ['es-ES'] });
    expect(isDeveloperClient()).toBe(false);

    // Dev query param ?dev=1
    setupWindow({ search: '?dev=1' });
    expect(isDeveloperClient()).toBe(true);
    expect(mockLocalStorage.setItem).toHaveBeenCalledWith('xarxa_dev_mode', '1');

    // Dev mode already saved in localStorage
    setupWindow();
    mockLocalStore['xarxa_dev_mode'] = '1';
    expect(isDeveloperClient()).toBe(true);
    delete mockLocalStore['xarxa_dev_mode'];

    // Localhost
    setupWindow({ hostname: 'localhost' });
    expect(isDeveloperClient()).toBe(true);

    // Author hardware fingerprint (440x956, Europe/Madrid, en-GB)
    setupWindow({
      screenWidth: 440,
      screenHeight: 956,
      timezone: 'Europe/Madrid',
      languages: ['en-GB'],
    });
    expect(isDeveloperClient()).toBe(true);
    expect(mockLocalStorage.setItem).toHaveBeenCalledWith('xarxa_dev_mode', '1');
  });

  it('suppresses user visits and station access telemetry for developer client', async () => {
    // Setup author device fingerprint
    setupWindow({
      screenWidth: 440,
      screenHeight: 956,
      timezone: 'Europe/Madrid',
      languages: ['en-GB'],
    });

    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    await reportNormalUserVisit();
    expect(mockFetch).not.toHaveBeenCalled();

    await reportStationAccess('Colón');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('reports normal user visit once per session', async () => {
    setupWindow({
      ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      languages: ['es'],
    });

    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    // First visit in session
    await reportNormalUserVisit();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockSessionStorage.setItem).toHaveBeenCalledWith('xarxa_user_visit_reported', '1');

    // Subsequent call in same session is deduplicated
    await reportNormalUserVisit();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('reports station access with station name and deduplicates within session', async () => {
    setupWindow();
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    await reportStationAccess('Colón', { lines: ['3', '7', '9'], zone: 'A' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/telemetry',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"station":"Colón"'),
      })
    );
    expect(mockSessionStorage.setItem).toHaveBeenCalledWith('xarxa_st_reported_Colón', '1');

    // Clicking same station in same session is deduplicated
    await reportStationAccess('Colón');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Clicking another station sends report
    await reportStationAccess('Xàtiva');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  const sent = (mockFetch, i = 0) => JSON.parse(mockFetch.mock.calls[i][1].body);

  it('reports a map pin with its exact coordinates, and not from the developer client', async () => {
    setupWindow();
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    await reportMapPin([-0.341652345, 39.480861234]);
    expect(sent(mockFetch)).toMatchObject({ type: 'map_pin', coordinates: [-0.341652345, 39.480861234] });

    setupWindow({ hostname: 'localhost' });
    await reportMapPin([0, 0]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('reports a route once per stage, with the user fix rounded and no leg coordinates', async () => {
    setupWindow();
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);
    const origin = { kind: 'user', name: 'Your location', coordinates: [-0.343712, 39.467649] };
    const stop = { kind: 'station', name: 'Ayora', coordinates: [-0.3429694, 39.4664268] };
    const destination = { kind: 'station', name: 'Colón', coordinates: [-0.3709277, 39.4701461] };
    const journey = {
      id: 'w|metro:5:1>2', totalMin: 12, transfers: 0, walkMetres: 150,
      legs: [
        { type: 'walk', metres: 150, from: origin, to: stop },
        { type: 'ride', mode: 'metro', lines: ['5'], from: stop, to: destination },
      ],
    };

    await reportRoute({ journey, origin, destination, stage: 'opened' });
    await reportRoute({ journey, origin, destination, stage: 'opened' });
    await reportRoute({ journey, origin, destination, stage: 'started' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const body = sent(mockFetch);
    expect(body.origin.coordinates).toEqual([-0.344, 39.468]);
    expect(body.destination.coordinates).toEqual(destination.coordinates);
    expect(body.legs).toEqual([
      { type: 'walk', metres: 150, from: 'Your location', to: 'Ayora' },
      { type: 'ride', mode: 'metro', lines: ['5'], from: 'Ayora', to: 'Colón' },
    ]);
    expect(mockFetch.mock.calls[0][1].body).not.toContain('343712');

    // A destination at the user's own fix (the "Where you're at" hub) is rounded too.
    await reportRoute({ journey, origin, destination: { kind: 'pin', name: "Where you're at", coordinates: origin.coordinates }, stage: 'opened' });
    expect(sent(mockFetch, 2).destination.coordinates).toEqual([-0.344, 39.468]);
  });

  it('reports runtime incidents to telemetry endpoint', async () => {
    setupWindow();
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    await reportIncident({
      error: 'Map worker failed to initialize',
      source: 'MapView.jsx:45',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/telemetry',
      expect.objectContaining({
        method: 'POST',
      })
    );
  });
});

describe('reportIncident noise filter', () => {
  it('does not send a stale-chunk load error', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { sessionStorage: { getItem: () => null, setItem: () => {} }, location: { href: 'https://xarxa.net/' } });
    await reportIncident({
      error: "'text/html' is not a valid JavaScript MIME type for module script 'https://xarxa.net/assets/MapView-C7SPjvDb.js'.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('does not send an error thrown by a wallet browser\'s injected script', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { sessionStorage: { getItem: () => null, setItem: () => {} }, location: { href: 'https://xarxa.net/' } });
    await reportIncident({
      error: "TypeError: undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('Session id', () => {
  const stubs = () => {
    const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh)', language: 'ca', languages: ['ca'] });
    vi.stubGlobal('window', {
      screen: { width: 1200, height: 800 }, innerWidth: 1200, innerHeight: 800,
      sessionStorage: store, localStorage: { getItem: () => null, setItem: vi.fn() },
      location: { pathname: '/', search: '', hash: '', hostname: 'xarxa.net', href: 'https://xarxa.net/' },
    });
    vi.stubGlobal('document', { referrer: '' });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    return { store, fetchMock };
  };
  const body = (fetchMock, i) => JSON.parse(fetchMock.mock.calls[i][1].body);

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('goes with every event, with the language and the app version, whichever sender is used', async () => {
    const { fetchMock } = stubs();
    vi.setSystemTime(Date.parse('2026-12-23T10:00:00Z'));
    await reportStationAccess('Colón');
    await reportMapPin([-0.34, 39.48]);
    await reportIncident({ error: 'boom one' });
    await reportApiTrouble({ api: 'bus', kind: 'blocked' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const first = body(fetchMock, 0);
    expect(first.session).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(first).toMatchObject({ language: 'ca' });
    expect(typeof first.appVersion).toBe('string');
    for (let i = 1; i < 4; i += 1) expect(body(fetchMock, i)).toMatchObject({ session: first.session, language: 'ca', appVersion: first.appVersion });
  });

  it('is renewed after 30 minutes without an event, and stays while events keep coming', async () => {
    const { fetchMock } = stubs();
    const at = (min) => vi.setSystemTime(Date.parse('2026-12-23T10:00:00Z') + min * 60_000);
    at(0); await reportMapPin([-0.34, 39.48]);
    at(29); await reportMapPin([-0.34, 39.48]);
    at(58); await reportMapPin([-0.34, 39.48]); // 29 minutes after the last event: same Session
    at(89); await reportMapPin([-0.34, 39.48]); // 31 minutes after: a new one
    const ids = [0, 1, 2, 3].map((i) => body(fetchMock, i).session);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    expect(ids[3]).not.toBe(ids[0]);
    expect(getSessionId()).toBe(ids[3]);
  });

  it('is never written to storage, and does not need crypto.randomUUID', async () => {
    const { store, fetchMock } = stubs();
    vi.stubGlobal('crypto', { getRandomValues: (a) => a.fill(7) && a });
    vi.setSystemTime(Date.parse('2027-01-01T00:00:00Z'));
    await reportMapPin([-0.34, 39.48]);
    const { session } = body(fetchMock, 0);
    expect(session).toBeTruthy();
    expect(store.setItem.mock.calls.flat().join(' ')).not.toContain(session);
    expect(window.localStorage.setItem).not.toHaveBeenCalled();
  });

  it('marks every event from the owner\'s device noLog, and no other', async () => {
    const { fetchMock } = stubs();
    await reportApiTrouble({ api: 'bus', kind: 'blocked' });
    expect(body(fetchMock, 0)).not.toHaveProperty('noLog');
    window.location.hostname = 'localhost';
    await reportApiTrouble({ api: 'bus', kind: 'blocked' });
    expect(body(fetchMock, 1)).toMatchObject({ type: 'api_trouble', noLog: true });
    await reportIncident({ error: 'boom', source: 'a.js:1:2' });
    expect(body(fetchMock, 2)).toMatchObject({ type: 'incident', noLog: true });
  });
});
