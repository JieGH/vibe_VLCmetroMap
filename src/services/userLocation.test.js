import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
const mockGeo = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  getCurrentPosition: vi.fn(async () => ({})),
  watchPosition: vi.fn(async () => 'w'),
}));
vi.mock('@capacitor/geolocation', () => ({ Geolocation: mockGeo }));
import {
  defaultProvider,
  locate,
  findNearestStation,
  resetPermissionCache,
  autoLocatePolicy,
  resolveAutoLocate,
  AUTO_LOCATE_PROMPTED_KEY,
  NEAREST_STATION_RANGE_M,
  MAX_USABLE_ACCURACY_M,
  watchLocation,
  MIN_WATCH_INTERVAL_MS,
} from './userLocation';

// Real coordinates from gtfs_expanded.json. Using the actual data rather than a
// fixture network is the point: the gates are calibrated against this network's
// real station spacing, so a synthetic one would test nothing.
const ANGEL_GUIMERA = [-0.3850361109, 39.4703025818];
const BENIMACLET = [-0.3623333275, 39.4848518372];
// 294 m due north of Benimaclet — inside the range, well outside the accuracy gate.
const NEAR_BENIMACLET = [-0.3623333275, 39.4875];
// Deep in the Albufera, 14 km from Font Almaguer, the closest Station of any.
const OFF_NETWORK = [-0.3, 39.3];

const fix = (coordinates, accuracy = 12) => ({
  coords: {
    longitude: coordinates[0],
    latitude: coordinates[1],
    accuracy,
  },
});

// Stands in for @capacitor/geolocation. `granted` by default, because the
// permission paths are exercised by their own cases below.
const fakeProvider = ({
  permission = 'granted',
  requested = 'granted',
  position = fix(NEAR_BENIMACLET),
  error = null,
  checkThrows = null,
  hang = false,
} = {}) => ({
  checkPermissions: async () => {
    if (checkThrows) throw checkThrows;
    return { location: permission };
  },
  requestPermissions: async () => ({ location: requested }),
  getCurrentPosition: async () => {
    if (hang) return new Promise(() => {});
    if (error) throw error;
    return position;
  },
});

const geolocationError = (code, message) => {
  const err = new Error(message);
  err.code = code;
  return err;
};

describe('findNearestStation', () => {
  it('returns the Station itself when standing on it', () => {
    const nearest = findNearestStation(ANGEL_GUIMERA);
    expect(nearest.station.properties.name).toBe('Àngel Guimerà');
    expect(nearest.distance).toBeLessThan(1);
  });

  it('picks the closest Station to a point between Stations', () => {
    const nearest = findNearestStation(NEAR_BENIMACLET);
    expect(nearest.station.properties.name).toBe('Benimaclet');
    expect(Math.round(nearest.distance)).toBe(294);
  });

  it('stays policy-free: it names the nearest Station however far away it is', () => {
    // The 2 km cutoff is locate()'s business, not this function's. Keeping the
    // search honest means the caller can say *how* far off the network you are.
    const nearest = findNearestStation(OFF_NETWORK);
    expect(nearest.station).toBeTruthy();
    expect(nearest.distance).toBeGreaterThan(NEAREST_STATION_RANGE_M);
  });

  it('returns the same feature object the map and search hand around', () => {
    // App.jsx passes whatever it is given straight to StationPanel, which reads
    // `.properties`, so a bare {name, coords} object would break the panel.
    const { station } = findNearestStation(BENIMACLET);
    expect(station.geometry.type).toBe('Point');
    expect(station.properties.lines).toContain('4');
  });
});

describe('locate', () => {
  beforeEach(() => {
    resetPermissionCache();
  });

  it('names the Nearest Station for a good fix near the network', async () => {
    const result = await locate({ provider: fakeProvider() });

    expect(result.status).toBe('located');
    expect(result.coordinates).toEqual(NEAR_BENIMACLET);
    expect(result.accuracy).toBe(12);
    expect(result.nearestStation.properties.name).toBe('Benimaclet');
    expect(Math.round(result.distance)).toBe(294);
    expect(result.reason).toBeNull();
  });

  it('locates but names no Station when the network is out of range', async () => {
    const result = await locate({
      provider: fakeProvider({ position: fix(OFF_NETWORK) }),
    });

    expect(result.status).toBe('located');
    expect(result.coordinates).toEqual(OFF_NETWORK);
    expect(result.nearestStation).toBeNull();
    expect(result.reason).toBe('out-of-range');
    expect(result.message).toMatch(/not near any metro station/i);
  });

  it('outside the map region: says so, gives no coordinates and asks no second fix (#429)', async () => {
    const provider = fakeProvider({ position: fix([-3.7038, 40.4168]) }); // Madrid
    provider.getCurrentPosition = vi.fn(provider.getCurrentPosition);
    const result = await locate({ provider });

    expect(result.status).toBe('outsideRegion');
    expect(result.coordinates).toBeNull();
    expect(result.nearestStation).toBeNull();
    expect(provider.getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('a rough first fix outside the region does not decide: the exact one does (#429)', async () => {
    const provider = fakeProvider();
    const madrid = fix([-3.7038, 40.4168], 5000);
    provider.getCurrentPosition = vi.fn(async (o) => (o.enableHighAccuracy ? fix(NEAR_BENIMACLET) : madrid));
    expect((await locate({ provider })).status).toBe('located');

    resetPermissionCache();
    provider.getCurrentPosition = vi.fn(async (o) => { if (o.enableHighAccuracy) throw Object.assign(new Error('x'), { code: 2 }); return madrid; });
    expect((await locate({ provider })).status).toBe('outsideRegion'); // no exact fix: the rough one is all there is
  });

  it('locates but names no Station when the fix is too rough to choose one', async () => {
    // Standing right on Benimaclet, but with a cell-tower fix. Half the gap to
    // the next Station is under 200 m network-wide, so a 900 m fix picks at
    // random — naming one would dress a coin flip up as an answer.
    const result = await locate({
      provider: fakeProvider({ position: fix(BENIMACLET, 900) }),
    });

    expect(result.status).toBe('located');
    expect(result.nearestStation).toBeNull();
    expect(result.reason).toBe('imprecise');
    expect(result.accuracy).toBe(900);
  });

  it('accepts a fix right at the accuracy limit', async () => {
    const result = await locate({
      provider: fakeProvider({ position: fix(NEAR_BENIMACLET, MAX_USABLE_ACCURACY_M) }),
    });

    expect(result.nearestStation.properties.name).toBe('Benimaclet');
    expect(result.reason).toBeNull();
  });

  it('asks again after a stored denial, and reports denied when the system still refuses', async () => {
    // Android keeps a stored "denied" that also outlives a switch to "Ask every time" in Settings; only the
    // system knows whether it will show the prompt, so it is asked.
    const requestPermissions = vi.fn(async () => ({ location: 'denied' }));
    const refused = await locate({ provider: { ...fakeProvider({ permission: 'denied' }), requestPermissions } });
    expect(requestPermissions).toHaveBeenCalledTimes(1);
    expect(refused.status).toBe('denied');
    expect(refused.message).toMatch(/settings/i);

    resetPermissionCache();
    const allowed = await locate({ provider: fakeProvider({ permission: 'denied', requested: 'granted' }) });
    expect(allowed.status).toBe('located');
  });

  it('prompts once when permission has not been asked for yet', async () => {
    const result = await locate({
      provider: fakeProvider({ permission: 'prompt', requested: 'granted' }),
    });

    expect(result.status).toBe('located');
  });

  it('reports a denial made at the prompt', async () => {
    const result = await locate({
      provider: fakeProvider({ permission: 'prompt', requested: 'denied' }),
    });

    expect(result.status).toBe('denied');
  });

  it('reports location services being off as its own status, not unavailable and not denied', async () => {
    // A different fix from "allow this app": the sentence says to turn Location on in the phone.
    for (const message of ['Location services are not enabled.', 'Request to enable location was denied.']) {
      resetPermissionCache();
      const result = await locate({ provider: fakeProvider({ checkThrows: new Error(message) }) });
      expect(result.status).toBe('servicesOff');
      expect(result.message).toMatch(/turn on location/i);
    }
  });

  it('maps the browser error codes onto the four statuses', async () => {
    const denied = await locate({
      provider: fakeProvider({ error: geolocationError(1, 'User denied Geolocation') }),
    });
    const unavailable = await locate({
      provider: fakeProvider({ error: geolocationError(2, 'Position unavailable') }),
    });
    const timedOut = await locate({
      provider: fakeProvider({ error: geolocationError(3, 'Timeout expired') }),
    });

    expect(denied.status).toBe('denied');
    expect(unavailable.status).toBe('unavailable');
    expect(timedOut.status).toBe('timeout');
  });

  it('classifies a native error by its message when it carries no code', async () => {
    // CoreLocation errors arrive through the bridge as plain messages.
    const result = await locate({
      provider: fakeProvider({ error: new Error('User denied location permission') }),
    });

    expect(result.status).toBe('denied');
  });

  // The plugin's web implementation has no requestPermissions at all — it
  // throws UNIMPLEMENTED — because in a browser it is getCurrentPosition itself
  // that raises the permission prompt. Treating that throw as a failure would
  // mean the very first press never works in Chrome, which is where all the
  // testing happens.
  const capacitorException = (code, message) => {
    const err = new Error(message);
    err.code = code;
    return err;
  };

  it('still gets a fix when the platform has no requestPermissions', async () => {
    const provider = fakeProvider({ permission: 'prompt' });
    provider.requestPermissions = async () => {
      throw capacitorException('UNIMPLEMENTED', 'Not implemented on web.');
    };

    const result = await locate({ provider });

    expect(result.status).toBe('located');
    expect(result.nearestStation.properties.name).toBe('Benimaclet');
  });

  it('still gets a fix when the browser has no Permissions API', async () => {
    const provider = fakeProvider({
      checkThrows: capacitorException('UNAVAILABLE', 'Permissions API not available in this browser'),
    });

    const result = await locate({ provider });

    expect(result.status).toBe('located');
  });

  it('reports the browser prompt being refused when there is no permissions API', async () => {
    // With no way to ask up front, the refusal only shows up as the error
    // getCurrentPosition rejects with.
    const provider = fakeProvider({ permission: 'prompt' });
    provider.requestPermissions = async () => {
      throw capacitorException('UNIMPLEMENTED', 'Not implemented on web.');
    };
    provider.getCurrentPosition = async () => {
      throw geolocationError(1, 'User denied Geolocation');
    };

    const result = await locate({ provider });

    expect(result.status).toBe('denied');
  });

  it('gives up on a fix that never arrives', async () => {
    // The plugin takes a timeout of its own, but a hung bridge call would leave
    // the button spinning forever, so locate() holds its own stopwatch too.
    const result = await locate({
      provider: fakeProvider({ hang: true }),
      timeoutMs: 20,
    });

    expect(result.status).toBe('timeout');
  });

  it('refuses on an insecure page, which Safari on iPhone will not geolocate on', async () => {
    const provider = fakeProvider();
    provider.getCurrentPosition = vi.fn(provider.getCurrentPosition);

    const result = await locate({ provider, isSecureContext: false });

    expect(result.status).toBe('insecure');
    expect(provider.getCurrentPosition).not.toHaveBeenCalled();
  });

  describe('a permission prompt that may still be open (the web)', () => {
    // A fix that only arrives after the person has read the prompt and tapped Allow.
    const slowAfterPrompt = (delayMs) => {
      const provider = fakeProvider({ permission: 'prompt' });
      provider.requestPermissions = async () => {
        throw capacitorException('UNIMPLEMENTED', 'Not implemented on web.');
      };
      provider.getCurrentPosition = () => new Promise((resolve) => setTimeout(() => resolve(fix(NEAR_BENIMACLET)), delayMs));
      return provider;
    };

    it('does not spend the fix timeout on the prompt', async () => {
      const result = await locate({ provider: slowAfterPrompt(120), timeoutMs: 40, promptGraceMs: 400 });

      expect(result.status).toBe('located');
    });

    it('still times out, after the grace, when no fix ever comes', async () => {
      const provider = fakeProvider({ permission: 'prompt', hang: true });
      provider.requestPermissions = async () => {
        throw capacitorException('UNIMPLEMENTED', 'Not implemented on web.');
      };
      const started = Date.now();

      const result = await locate({ provider, timeoutMs: 30, promptGraceMs: 120 });

      expect(result.status).toBe('timeout');
      expect(Date.now() - started).toBeGreaterThanOrEqual(120);
    });

    it('keeps the short budget once permission is granted', async () => {
      const provider = fakeProvider({ permission: 'granted' });
      provider.getCurrentPosition = () => new Promise((resolve) => setTimeout(() => resolve(fix(NEAR_BENIMACLET)), 200));

      const result = await locate({ provider, timeoutMs: 40, promptGraceMs: 400 });

      expect(result.status).toBe('timeout');
    });
  });

  it('always says something a person can read', async () => {
    const results = await Promise.all([
      locate({ provider: fakeProvider() }),
      locate({ provider: fakeProvider({ permission: 'denied' }) }),
      locate({ provider: fakeProvider({ error: geolocationError(2, 'nope') }) }),
      locate({ provider: fakeProvider({ hang: true }), timeoutMs: 20 }),
    ]);

    for (const result of results) {
      expect(typeof result.message).toBe('string');
      expect(result.message.length).toBeGreaterThan(0);
    }
  });

  describe('performance & latency optimizations (Issue #23)', () => {
    beforeEach(() => {
      resetPermissionCache();
    });

    it('caches granted permission across consecutive locate calls', async () => {
      let checkCount = 0;
      const provider = fakeProvider();
      provider.checkPermissions = async () => {
        checkCount++;
        return { location: 'granted' };
      };

      await locate({ provider });
      expect(checkCount).toBe(1);

      await locate({ provider });
      expect(checkCount).toBe(1); // Reuses cached permission, avoiding native bridge latency
    });

    it('clears permission cache if getCurrentPosition fails with denied', async () => {
      let checkCount = 0;
      const provider = fakeProvider();
      provider.checkPermissions = async () => {
        checkCount++;
        return { location: 'granted' };
      };

      await locate({ provider });
      expect(checkCount).toBe(1);

      // Subsequent call where user revoked permission in device settings
      provider.getCurrentPosition = async () => {
        throw geolocationError(1, 'User denied Geolocation');
      };

      const deniedResult = await locate({ provider });
      expect(deniedResult.status).toBe('denied');

      // Next call must re-check permissions since cache was cleared
      provider.getCurrentPosition = async () => fix(NEAR_BENIMACLET);
      await locate({ provider });
      expect(checkCount).toBe(2);
    });

    it('calls onProgressiveFix with stage 1 fix and refines with stage 2 high-accuracy fix', async () => {
      const calls = [];
      const provider = fakeProvider();
      provider.getCurrentPosition = async (options) => {
        calls.push(options);
        if (options && options.enableHighAccuracy === false) {
          return fix(NEAR_BENIMACLET, 65); // Stage 1: cell/Wi-Fi fix (65m)
        }
        return fix(BENIMACLET, 8); // Stage 2: refined fix (8m)
      };

      const progressiveUpdates = [];
      const result = await locate({
        provider,
        onProgressiveFix: (update) => progressiveUpdates.push(update),
      });

      expect(progressiveUpdates.length).toBe(1);
      expect(progressiveUpdates[0].accuracy).toBe(65);
      expect(progressiveUpdates[0].nearestStation.properties.name).toBe('Benimaclet');

      expect(result.accuracy).toBe(8);
      expect(result.isRefinement).toBe(true);
      expect(calls.length).toBe(2);
      expect(calls[0].enableHighAccuracy).toBe(false);
      expect(calls[0].maximumAge).toBe(30000);
      expect(calls[1].enableHighAccuracy).toBe(true);
      expect(calls[1].maximumAge).toBe(5000);
    });

    it('short-circuits stage 2 when stage 1 fix is already highly accurate (<= 15m)', async () => {
      const calls = [];
      const provider = fakeProvider();
      provider.getCurrentPosition = async (options) => {
        calls.push(options);
        return fix(NEAR_BENIMACLET, 10); // High accuracy immediately from cache/assisted fix
      };

      const result = await locate({ provider });
      expect(result.accuracy).toBe(10);
      expect(calls.length).toBe(1);
      expect(calls[0].enableHighAccuracy).toBe(false);
    });

    it('gracefully falls back to stage 1 fix if stage 2 high-accuracy fix times out', async () => {
      const provider = fakeProvider();
      provider.getCurrentPosition = async (options) => {
        if (options && options.enableHighAccuracy === false) {
          return fix(NEAR_BENIMACLET, 45); // Usable cell/Wi-Fi fix
        }
        // Stage 2 hangs (e.g. underground metro entrance)
        return new Promise(() => {});
      };

      const result = await locate({
        provider,
        timeoutMs: 30, // fast timeout for test
      });

      expect(result.status).toBe('located');
      expect(result.accuracy).toBe(45);
      expect(result.nearestStation.properties.name).toBe('Benimaclet');
    });

    it('preserves stage 1 fix if stage 2 returns a degraded or imprecise reading', async () => {
      const provider = fakeProvider();
      provider.getCurrentPosition = async (options) => {
        if (options && options.enableHighAccuracy === false) {
          return fix(BENIMACLET, 35); // Usable stage 1 fix
        }
        // Stage 2 returns worse accuracy (e.g. 600m / imprecise)
        return fix(BENIMACLET, 600);
      };

      const result = await locate({ provider });
      expect(result.status).toBe('located');
      expect(result.accuracy).toBe(35);
      expect(result.nearestStation.properties.name).toBe('Benimaclet');
    });
  });
});

const spied = (p) => ({
  checkPermissions: vi.fn(p.checkPermissions),
  requestPermissions: vi.fn(p.requestPermissions),
  getCurrentPosition: vi.fn(p.getCurrentPosition),
});

describe('locate rationale hook (beforePrompt)', () => {
  beforeEach(() => {
    resetPermissionCache();
  });

  it('asks before the system prompt and proceeds on yes', async () => {
    const provider = spied(fakeProvider({ permission: 'prompt', requested: 'granted' }));
    const beforePrompt = vi.fn(async () => true);
    const result = await locate({ provider, beforePrompt });
    expect(beforePrompt).toHaveBeenCalledTimes(1);
    expect(provider.requestPermissions).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('located');
  });

  it('does not raise the system prompt when the viewer declines', async () => {
    const provider = spied(fakeProvider({ permission: 'prompt' }));
    const result = await locate({ provider, beforePrompt: async () => false });
    expect(result.status).toBe('declined');
    expect(provider.requestPermissions).not.toHaveBeenCalled();
    expect(provider.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('is not consulted when permission is already granted or denied (the explanation was shown before)', async () => {
    const beforePrompt = vi.fn(async () => true);
    await locate({ provider: fakeProvider({ permission: 'granted' }), beforePrompt });
    resetPermissionCache();
    const denied = await locate({ provider: fakeProvider({ permission: 'denied', requested: 'denied' }), beforePrompt });
    expect(beforePrompt).not.toHaveBeenCalled();
    expect(denied.status).toBe('denied');
  });
});

describe('Approximate location (Android 12+, coarse only)', () => {
  beforeEach(() => {
    resetPermissionCache();
  });

  const coarseProvider = (states, accuracy = 1800) => {
    const calls = [];
    return {
      calls,
      checkPermissions: async () => states,
      requestPermissions: async () => states,
      getCurrentPosition: async (options) => {
        calls.push(options);
        return { coords: { longitude: -0.3774, latitude: 39.4699, accuracy } };
      },
    };
  };

  it('is located and imprecise, and never asks for high accuracy', async () => {
    const provider = coarseProvider({ location: 'prompt-with-rationale', coarseLocation: 'granted' });
    const r = await locate({ isSecureContext: true, timeoutMs: 200, provider });
    expect({ status: r.status, reason: r.reason }).toEqual({ status: 'located', reason: 'imprecise' });
    expect(provider.calls.length).toBe(1);
    expect(provider.calls.every((o) => o.enableHighAccuracy === false)).toBe(true);
  });

  it('asks for high accuracy at the next locate once Precise is granted', async () => {
    const provider = coarseProvider({ location: 'denied', coarseLocation: 'granted' });
    await locate({ isSecureContext: true, timeoutMs: 200, provider });
    provider.checkPermissions = async () => ({ location: 'granted', coarseLocation: 'granted' });
    await locate({ isSecureContext: true, timeoutMs: 200, provider });
    expect(provider.calls.some((o) => o.enableHighAccuracy === true)).toBe(true);
  });

  it.each([
    ['a fix that takes 4 s', { location: 'denied', coarseLocation: 'granted' }, 0],
    ['a prompt read for 12 s and a fix that takes 4 s', { location: 'prompt', coarseLocation: 'prompt' }, 12000],
  ])('waits the whole time budget: %s', async (_, before, promptMs) => {
    vi.useFakeTimers();
    try {
      const after = { location: 'denied', coarseLocation: 'granted' };
      const slow = (ms, value) => new Promise((r) => { setTimeout(() => r(value), ms); });
      const pending = locate({ isSecureContext: true, provider: {
        checkPermissions: async () => before,
        requestPermissions: () => slow(promptMs, after),
        getCurrentPosition: () => slow(4000, { coords: { longitude: -0.3774, latitude: 39.4699, accuracy: 1800 } }),
      } });
      await vi.advanceTimersByTimeAsync(promptMs + 11000);
      expect(await pending).toMatchObject({ status: 'located', reason: 'imprecise' });
    } finally { vi.useRealTimers(); }
  });

  it('keeps the live tracker watch and resume fix off high accuracy while only coarse is held', async () => {
    mockGeo.checkPermissions.mockResolvedValue({ location: 'denied', coarseLocation: 'granted' });
    await defaultProvider.watchPosition({ enableHighAccuracy: true }, () => {});
    await defaultProvider.getCurrentPosition({ enableHighAccuracy: true });
    expect(mockGeo.watchPosition.mock.calls[0][0].enableHighAccuracy).toBe(false);
    expect(mockGeo.getCurrentPosition.mock.calls[0][0].enableHighAccuracy).toBe(false);
    mockGeo.checkPermissions.mockResolvedValue({ location: 'granted', coarseLocation: 'granted' });
    await defaultProvider.watchPosition({ enableHighAccuracy: true }, () => {});
    expect(mockGeo.watchPosition.mock.calls[1][0].enableHighAccuracy).toBe(true);
  });

  it('lets the launch locate run', async () => {
    const verdict = await resolveAutoLocate({
      provider: coarseProvider({ location: 'denied', coarseLocation: 'granted' }),
      isNative: true,
      storage: { getItem: () => null, setItem: () => {} },
    });
    expect(verdict).toBe('locate');
  });
});

describe('autoLocatePolicy', () => {
  const cases = [
    // [isNative, permission, askedBefore, verdict]
    [true, 'granted', false, 'locate'],
    [true, 'granted', true, 'locate'],
    [true, 'prompt', false, 'prompt-then-locate'],
    [true, 'prompt-with-rationale', false, 'prompt-then-locate'],
    [true, 'prompt', true, 'skip'],
    [true, 'prompt-with-rationale', true, 'skip'],
    [true, 'denied', false, 'skip'],
    [true, 'denied', true, 'skip'],
    [true, 'unknown', false, 'skip'],
    [false, 'granted', false, 'locate'],
    [false, 'granted', true, 'locate'],
    [false, 'prompt', false, 'prompt-then-locate'],
    [false, 'prompt', true, 'skip'],
    [false, 'denied', false, 'skip'],
    [false, 'denied', true, 'skip'],
    [false, 'unknown', false, 'prompt-then-locate'],
    [false, 'unknown', true, 'skip'],
  ];

  it.each(cases)('native=%s permission=%s asked=%s -> %s', (isNative, permission, askedBefore, verdict) => {
    expect(autoLocatePolicy({ isNative, permission, askedBefore })).toBe(verdict);
  });
});

describe('resolveAutoLocate', () => {
  const memoryStorage = (initial = {}) => {
    const data = { ...initial };
    return {
      getItem: (k) => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); },
      data,
    };
  };

  it('marks the prompt flag when a native first launch is allowed to ask', async () => {
    const storage = memoryStorage();
    const verdict = await resolveAutoLocate({
      provider: fakeProvider({ permission: 'prompt' }),
      isNative: true,
      storage,
    });
    expect(verdict).toBe('locate');
    expect(storage.data[AUTO_LOCATE_PROMPTED_KEY]).toBe('1');
  });

  it('skips a native prompt state once the flag is set', async () => {
    const storage = memoryStorage({ [AUTO_LOCATE_PROMPTED_KEY]: '1' });
    expect(await resolveAutoLocate({
      provider: fakeProvider({ permission: 'prompt' }),
      isNative: true,
      storage,
    })).toBe('skip');
  });

  it('asks on the web too, once, and records it', async () => {
    const storage = memoryStorage();
    expect(await resolveAutoLocate({
      provider: fakeProvider({ permission: 'prompt' }),
      isNative: false,
      storage,
    })).toBe('locate');
    expect(storage.data[AUTO_LOCATE_PROMPTED_KEY]).toBe('1');
    expect(await resolveAutoLocate({
      provider: fakeProvider({ permission: 'prompt' }),
      isNative: false,
      storage,
    })).toBe('skip');
  });

  it('never prompts a viewer who has blocked the site', async () => {
    const storage = memoryStorage();
    expect(await resolveAutoLocate({
      provider: fakeProvider({ permission: 'denied' }),
      isNative: false,
      storage,
    })).toBe('skip');
    expect(storage.data).toEqual({});
  });

  it('still tries once on the web when the permission cannot be read (no Permissions API)', async () => {
    const storage = memoryStorage();
    expect(await resolveAutoLocate({
      provider: fakeProvider({ checkThrows: geolocationError('UNIMPLEMENTED', 'no') }),
      isNative: false,
      storage,
    })).toBe('locate');
    expect(storage.data[AUTO_LOCATE_PROMPTED_KEY]).toBe('1');
  });

  it('skips on native when the permission cannot be read', async () => {
    expect(await resolveAutoLocate({
      provider: fakeProvider({ checkThrows: geolocationError('UNIMPLEMENTED', 'no') }),
      isNative: true,
      storage: memoryStorage(),
    })).toBe('skip');
  });

  it('treats unreadable storage as already asked', async () => {
    const storage = { getItem: () => { throw new Error('blocked'); }, setItem: () => {} };
    expect(await resolveAutoLocate({
      provider: fakeProvider({ permission: 'prompt' }),
      isNative: true,
      storage,
    })).toBe('skip');
  });
});

describe('watchLocation', () => {
  const watcher = () => {
    let callback = null;
    const provider = {
      watchPosition: vi.fn(async (options, cb) => { callback = cb; return 'w1'; }),
      clearWatch: vi.fn(async () => {}),
    };
    return { provider, push: (reading, error) => callback(reading, error) };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('passes on fixes, with their coordinates and accuracy', async () => {
    const { provider, push } = watcher();
    const onFix = vi.fn();
    watchLocation({ onFix, provider, now: () => 10_000 });
    await tick();
    push(fix(BENIMACLET, 9));
    expect(onFix).toHaveBeenCalledWith({ coordinates: BENIMACLET, accuracy: 9 });
  });

  it('drops fixes that are too rough, errors, and fixes arriving too fast', async () => {
    const { provider, push } = watcher();
    const onFix = vi.fn();
    let clock = 10_000;
    watchLocation({ onFix, provider, now: () => clock });
    await tick();
    push(fix(BENIMACLET, MAX_USABLE_ACCURACY_M + 1));
    push(null, new Error('boom'));
    expect(onFix).not.toHaveBeenCalled();
    push(fix(BENIMACLET, 10));
    clock += MIN_WATCH_INTERVAL_MS - 1;
    push(fix(ANGEL_GUIMERA, 10));
    expect(onFix).toHaveBeenCalledTimes(1);
    clock += 1;
    push(fix(ANGEL_GUIMERA, 10));
    expect(onFix).toHaveBeenCalledTimes(2);
  });

  it('stops: clears the watch, and ignores anything that arrives afterwards', async () => {
    const { provider, push } = watcher();
    const onFix = vi.fn();
    const stop = watchLocation({ onFix, provider, now: () => 1 });
    await tick();
    stop();
    expect(provider.clearWatch).toHaveBeenCalledWith('w1');
    push(fix(BENIMACLET, 5));
    expect(onFix).not.toHaveBeenCalled();
  });

  it('stops cleanly even before the watch has started', async () => {
    const { provider } = watcher();
    const stop = watchLocation({ onFix: () => {}, provider });
    stop();
    await tick();
    expect(provider.clearWatch).toHaveBeenCalledWith('w1');
  });

  it('does nothing on a provider with no watch', () => {
    const stop = watchLocation({ onFix: () => {}, provider: {} });
    expect(() => stop()).not.toThrow();
  });
});
