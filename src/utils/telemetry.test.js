import { Capacitor } from '@capacitor/core';
import { APP_RELEASE } from './appRelease';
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

    // The installed apps also run from localhost (Capacitor), and their users are not developers.
    const native = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    setupWindow({ hostname: 'localhost', screenWidth: 390, screenHeight: 844, languages: ['es-ES'] });
    expect(isDeveloperClient()).toBe(false);
    native.mockRestore();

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
    expect(mockSessionStorage.setItem).not.toHaveBeenCalled(); // the dedupe lives in page memory, not in storage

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
    expect(mockSessionStorage.setItem).not.toHaveBeenCalled();

    // Clicking same station in same session is deduplicated
    await reportStationAccess('Colón');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Clicking another station sends report
    await reportStationAccess('Xàtiva');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  const sent = (mockFetch, i = 0) => JSON.parse(mockFetch.mock.calls[i][1].body);

  it('reports a map pin rounded to about 100 m, and not from the developer client', async () => {
    setupWindow();
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    await reportMapPin([-0.341652345, 39.480861234]);
    expect(sent(mockFetch)).toMatchObject({ type: 'map_pin', coordinates: [-0.342, 39.481] });
    expect(mockFetch.mock.calls[0][1].body).not.toContain('341652');

    setupWindow({ hostname: 'localhost' });
    await reportMapPin([0, 0]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('reports a route once per stage, both ends rounded, no leg coordinates and no address names', async () => {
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
    expect(body.destination.coordinates).toEqual([-0.371, 39.47]);
    expect(body.origin.name).toBe('Pin or address');
    expect(body.legs).toEqual([
      { type: 'walk', metres: 150, from: 'Pin or address', to: 'Ayora' },
      { type: 'ride', mode: 'metro', lines: ['5'], from: 'Ayora', to: 'Colón' },
    ]);
    expect(mockFetch.mock.calls[0][1].body).not.toContain('343712');

    // A destination at the user's own fix (the "Where you're at" hub) is rounded too.
    await reportRoute({ journey, origin, destination: { kind: 'pin', name: "Where you're at", coordinates: origin.coordinates }, stage: 'opened' });
    expect(sent(mockFetch, 2).destination.coordinates).toEqual([-0.344, 39.468]);
    expect(sent(mockFetch, 2).destination.name).toBe('Pin or address');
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
    await reportStationAccess('Benimaclet');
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

describe('Usage events (ADR-0029)', () => {
  let t;
  let fetchMock;
  const MIN = 60_000;
  const at = (min) => vi.setSystemTime(Date.parse('2026-12-23T10:00:00Z') + min * MIN);
  const body = (i) => JSON.parse(fetchMock.mock.calls[i][1].body);
  const stubs = ({ hostname = 'xarxa.net', ua = 'Mozilla/5.0 (Macintosh)' } = {}) => {
    vi.stubGlobal('navigator', { userAgent: ua, language: 'es', languages: ['es'] });
    vi.stubGlobal('window', {
      screen: { width: 1200, height: 800 }, innerWidth: 1200, innerHeight: 800,
      sessionStorage: { getItem: vi.fn(() => null), setItem: vi.fn() }, localStorage: { getItem: () => null, setItem: vi.fn() },
      location: { pathname: '/', search: '', hash: '', hostname, href: `https://${hostname}/` },
    });
    vi.stubGlobal('document', { referrer: '' });
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.resetModules(); // each test starts with an empty Session and an empty memory of what was sent
    t = await import('./telemetry');
    stubs();
    at(0);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('sends a feature open as its feature and name, and a name that is absent as null', async () => {
    await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Colón' });
    await t.reportUsage('feature_open', { feature: 'flight_board' });
    expect(body(0)).toMatchObject({ type: 'feature_open', feature: 'bus_stop', name: 'Colón', platform: 'Web Desktop' });
    expect(body(1)).toMatchObject({ type: 'feature_open', feature: 'flight_board', name: null });
    expect(body(0).session).toBe(body(1).session);
    expect(window.sessionStorage.setItem).not.toHaveBeenCalled();
  });

  it('sends the release number with the commit beside it, and names the Google Play build', async () => {
    await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Colón' });
    const sha = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : '';
    expect(body(0).appVersion).toBe(sha ? `${APP_RELEASE} (${sha})` : APP_RELEASE);
    expect(body(0).appVersion.length).toBeLessThanOrEqual(40);
    vi.stubEnv('VITE_PLAY', '1');
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    await t.reportUsage('feature_open', { feature: 'flight_board' });
    await t.reportApiTrouble({ api: 'bus', kind: 'blocked' });
    expect(body(1).platform).toBe('Android Play');
    expect(body(2).platform).toBe('Android Play');
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends a feature and name once per Session, and again in the next Session', async () => {
    await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Colón' });
    at(10); await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Colón' });
    await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Xàtiva' });
    await t.reportUsage('feature_open', { feature: 'bus_line', name: 'Colón' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    at(41); await t.reportUsage('feature_open', { feature: 'bus_stop', name: 'Colón' }); // 31 minutes after the last event
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(body(3).session).not.toBe(body(0).session);
  });

  it('does not count a repeated tap as an event, so it does not keep a Session alive', async () => {
    await t.reportUsage('feature_open', { feature: 'search' });
    at(20); await t.reportUsage('feature_open', { feature: 'search' }); // nothing sent
    at(31); await t.reportUsage('feature_open', { feature: 'search' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(body(1).session).not.toBe(body(0).session);
  });

  it('does not mark a failed send as sent', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await t.reportUsage('feature_open', { feature: 'locate' });
    await t.reportUsage('feature_open', { feature: 'locate' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await t.reportUsage('feature_open', { feature: 'locate' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends an Unmet Need with its reason and leaves the once-per-search rule to the caller', async () => {
    await t.reportUsage('unmet_need', { need: 'no_journey', reason: 'no_stop_near' });
    await t.reportUsage('unmet_need', { need: 'no_results' });
    expect(body(0)).toMatchObject({ type: 'unmet_need', need: 'no_journey', reason: 'no_stop_near' });
    expect(body(1)).toMatchObject({ type: 'unmet_need', need: 'no_results', reason: null });
    await t.reportUsage('unmet_need', { need: 'no_results' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('sends nothing from the owner\'s device or an automated browser, and never throws', async () => {
    stubs({ hostname: 'localhost' });
    await t.reportUsage('feature_open', { feature: 'search' });
    await t.reportUsage('unmet_need', { need: 'no_results' });
    stubs({ ua: 'Mozilla/5.0 HeadlessChrome/120' });
    await t.reportUsage('feature_open', { feature: 'search' });
    expect(fetchMock).not.toHaveBeenCalled();
    stubs();
    fetchMock.mockImplementation(() => { throw new Error('boom'); });
    await expect(t.reportUsage('unmet_need', { need: 'no_results' })).resolves.toBeUndefined();
  });

  it('names a bus stop and line with their network', () => {
    expect(t.usageStopName({ name: 'Colón' })).toBe('Colón');
    expect(t.usageStopName({ stopName: 'Colón', network: 'emt' })).toBe('Colón');
    expect(t.usageStopName({ name: 'Colón', network: 'metrobus' })).toBe('MetroBus · Colón');
    expect(t.usageStopName({})).toBeNull();
    expect(t.usageLineName({ id: '1' })).toBe('EMT 1');
    expect(t.usageLineName({ id: '161A', network: 'metrobus' })).toBe('MetroBus 161A');
    expect(t.usageLineName(null)).toBeNull();
  });

  it('sends the visit, a station and a route again in a new Session, with no storage key', async () => {
    const origin = { kind: 'user', name: 'Your location', coordinates: [-0.34, 39.46] };
    const destination = { kind: 'station', name: 'Colón', coordinates: [-0.37, 39.47] };
    const journey = { id: 'j1', totalMin: 5, transfers: 0, walkMetres: 0, legs: [{ type: 'ride', mode: 'metro', lines: ['5'], from: origin, to: destination }] };
    const all = async () => {
      await t.reportNormalUserVisit();
      await t.reportStationAccess('Colón');
      await t.reportRoute({ journey, origin, destination, stage: 'opened' });
    };
    await all();
    at(5); await all();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    at(40); await all();
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(new Set([body(0).session, body(3).session, body(5).session]).size).toBe(2);
    expect(window.sessionStorage.setItem).not.toHaveBeenCalled();
  });

  it('sends the pathname and mode of a page, not its query string, for a visit, a station and an incident', async () => {
    window.location.search = '?mode=dashboard&q=Carrer+Colon&lat=39.4701';
    await t.reportNormalUserVisit();
    await t.reportStationAccess('Colón');
    await t.reportIncident({ error: 'boom in the query test' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 3; i += 1) expect(fetchMock.mock.calls[i][1].body).not.toMatch(/Colon&|lat=|39\.4701|q=/);
    expect(body(0)).toMatchObject({ path: '/', mode: 'dashboard' });
  });

  describe('the switch for automatic reports', () => {
    let sw;
    // A fresh page each time: an answer that could not be saved lives in the module.
    beforeEach(async () => { vi.resetModules(); t = await import('./telemetry'); sw = await import('./reportsSwitch'); });
    const everySender = async () => {
      await t.reportNormalUserVisit();
      await t.reportStationAccess('Colón');
      await t.reportMapPin([-0.34, 39.48]);
      const place = { kind: 'station', name: 'Ayora', coordinates: [-0.34, 39.46] };
      await t.reportRoute({ journey: { id: 'j', legs: [] }, origin: place, destination: place, stage: 'opened' });
      await t.reportUsage('feature_open', { feature: 'search', name: null });
      await t.reportUsage('unmet_need', { need: 'no_results' });
      await t.reportIncident({ error: 'switch test error' });
      await t.reportApiTrouble({ api: 'bus', kind: 'blocked' });
    };

    it('sends nothing of any type when off, and everything again when on, as it was not marked as sent', async () => {
      sw.setReportsOn(false);
      await everySender();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.setItem).not.toHaveBeenCalled(); // the incident is not remembered as reported
      sw.setReportsOn(true);
      await everySender();
      expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).type)).toEqual(
        ['user_visit', 'station_access', 'map_pin', 'route', 'feature_open', 'unmet_need', 'incident', 'api_trouble'],
      );
    });

    it('is on at a fresh start: no stored answer, every sender sends (#406)', async () => {
      vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
      expect(sw.reportsOn()).toBe(true);
      await everySender();
      expect(fetchMock).toHaveBeenCalledTimes(8);
    });

    it('a stored "off" stays off, and a stored "on" is on', async () => {
      const store = { xarxa_reports: '0' };
      vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } });
      expect(sw.reportsOn()).toBe(false);
      await everySender();
      expect(fetchMock).not.toHaveBeenCalled();
      store.xarxa_reports = '1';
      expect(sw.reportsOn()).toBe(true);
    });

    it('does not break when storage is blocked: on by default, and a choice holds for the page', async () => {
      const blocked = () => { throw new Error('blocked'); };
      vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
      expect(sw.reportsOn()).toBe(true);
      sw.setReportsOn(false);
      expect(sw.reportsOn()).toBe(false);
      await everySender();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('does not mark a failed visit as sent', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await t.reportNormalUserVisit();
    await t.reportNormalUserVisit();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
