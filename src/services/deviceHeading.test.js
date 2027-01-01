import { describe, it, expect, vi } from 'vitest';

import { createDeviceHeading, MIN_CHANGE_DEG, NO_COMPASS_AFTER_MS, UPDATE_INTERVAL_MS } from './deviceHeading';

// Event shapes, not recordings from a phone.
// Chrome and Android web view, W3C Device Orientation §6.2: https://www.w3.org/TR/orientation-event/
const chrome = (alpha, beta = 0, gamma = 0) => ({ type: 'deviceorientationabsolute', absolute: true, alpha, beta, gamma });

// iPhone Safari: alpha is relative, the compass is in webkit* (clockwise from north, accuracy -1 = invalid).
// https://developer.apple.com/documentation/webkitjsdk/deviceorientationevent ; WebKit fills it from
// CLHeading.magneticHeading, measured from the portrait top: Source/WebCore/platform/ios/WebCoreMotionManager.mm
const safari = (webkitCompassHeading, { webkitCompassAccuracy = 10, alpha = 12, beta = 0, gamma = 0 } = {}) => (
  { type: 'deviceorientation', absolute: false, alpha, beta, gamma, webkitCompassHeading, webkitCompassAccuracy }
);

const harness = ({ angle = 0, orientation, DeviceOrientationEvent = function DeviceOrientationEvent() {} } = {}) => {
  let clock = 1_000_000;
  const timers = [];
  const listeners = new Map(); // event name -> Set
  const docListeners = new Set();
  const win = {
    DeviceOrientationEvent,
    orientation, // Safari's older window.orientation
    screen: angle === null ? {} : { orientation: { angle } },
    addEventListener: (type, fn) => listeners.set(type, (listeners.get(type) ?? new Set()).add(fn)),
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
  };
  const doc = {
    hidden: false,
    addEventListener: (_, fn) => docListeners.add(fn),
    removeEventListener: (_, fn) => docListeners.delete(fn),
  };
  const headings = [];
  const compass = createDeviceHeading({
    onHeading: (h) => headings.push(Math.round(h * 10) / 10),
    win,
    doc,
    now: () => clock,
    setTimer: (fn, ms) => { const t = { fn, at: clock + ms }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      if (!timers[0] || timers[0].at > end) break;
      const next = timers.shift();
      clock = next.at;
      next.fn();
    }
    clock = end;
  };
  const emit = (event) => [...(listeners.get(event.type) ?? [])].forEach((fn) => fn(event));
  const setHidden = (hidden) => { doc.hidden = hidden; [...docListeners].forEach((fn) => fn()); };
  const listening = () => [...listeners.values()].reduce((n, set) => n + set.size, 0) + docListeners.size;
  return { compass, headings, emit, advance, setHidden, listening, timers, doc, docListeners };
};

// The first reading after start() is reported as it is.
const headingFor = async (event, options) => {
  const h = harness(options);
  const result = h.compass.start();
  h.emit(event);
  await result;
  return h.headings[0];
};

describe('Device Heading, Chrome and Android', () => {
  it('turns alpha (counter-clockwise) into degrees clockwise from north', async () => {
    const h = harness();
    const result = h.compass.start();
    h.emit(chrome(90));
    expect(await result).toBe('ready');
    expect(h.headings).toEqual([270]);
  });
});

describe('Device Heading with the phone tilted and the screen turned', () => {
  // Chrome: alpha, beta, gamma while the viewer faces east.
  it.each([
    ['flat', chrome(270, 0, 0), 0],
    ['held upright (beta 90)', chrome(270, 90, 0), 0],
    ['upright, where the browser splits the same pose into alpha and gamma', chrome(300, 90, -30), 0],
    ['flat, screen turned to landscape (angle 90)', chrome(0, 0, 0), 90],
    ['upright in landscape (angle 90)', chrome(0, 0, -90), 90],
    ['flat, screen turned the other way (angle 270)', chrome(180, 0, 0), 270],
    ['tilted 45', chrome(270, 45, 0), 0],
    ['top tipped down 30 (negative beta)', chrome(270, -30, 0), 0],
    ['tipped 50 past upright', chrome(270, 140, 0), 0],
    // Rolled by r while upright, back to the east: the screen top is (0 east, -sin r north, cos r up) and the
    // right edge has -sin r up; in the W3C matrix that is beta 90 - r, gamma +-90, alpha 180 (r > 0) or 0.
    ['upright, rolled 30 to the right', chrome(180, 60, 90), 0],
    ['upright, rolled 30 to the left', chrome(0, 60, -90), 0],
    ['upright, rolled 90', chrome(180, 0, 90), 0],
  ])('faces east: %s', async (_, event, angle) => {
    expect(await headingFor(event, { angle })).toBe(90);
  });
});

describe('Device Heading, iPhone browsers', () => {
  it('takes webkitCompassHeading, not the relative alpha', async () => {
    expect(await headingFor(safari(90))).toBe(90);
  });

  it.each([[90, 0], [-90, 180], [270, 180]])('adds the screen angle %i to the portrait-top heading', async (angle, compass) => {
    expect(await headingFor(safari(compass), { angle })).toBe(90);
  });

  // iOS 16.4 swapped screen.orientation.angle in landscape: https://bugs.webkit.org/show_bug.cgi?id=254863
  it('prefers window.orientation where the two disagree', async () => {
    expect(await headingFor(safari(0), { angle: 270, orientation: 90 })).toBe(90);
  });

  it('works with window.orientation alone, without screen.orientation', async () => {
    expect(await headingFor(safari(180), { angle: null, orientation: -90 })).toBe(90);
  });

  it('keeps screen.orientation.angle first for the absolute reading', async () => {
    expect(await headingFor(chrome(0), { angle: 90, orientation: -90 })).toBe(90);
  });
});

describe('Device Heading, no usable reading', () => {
  it.each([
    ['a relative deviceorientation event', { type: 'deviceorientation', absolute: false, alpha: 90, beta: 0, gamma: 0 }],
    ['null angles (Chrome without a sensor)', { type: 'deviceorientationabsolute', absolute: true, alpha: null, beta: null, gamma: null }],
    ['an uncalibrated iPhone compass', safari(0, { webkitCompassAccuracy: -1 })],
  ])('answers noCompass after 1 second for %s', async (_, event) => {
    const h = harness();
    const result = h.compass.start();
    h.emit(event);
    h.advance(NO_COMPASS_AFTER_MS);
    expect(await result).toBe('noCompass');
    expect(h.headings).toEqual([]);
    expect(h.listening()).toBe(0);
  });

  it('answers noCompass where there is no window', async () => {
    expect(await createDeviceHeading({ onHeading: () => {}, win: null, doc: null }).start()).toBe('noCompass');
  });
});

// iPhone: https://developer.apple.com/documentation/webkitjsdk/deviceorientationevent, W3C §6.3.3 (needs a press)
const withPermission = (requestPermission) => Object.assign(function DeviceOrientationEvent() {}, { requestPermission });

describe('Device Heading, iPhone permission', () => {
  it('asks inside start() itself, before anything is awaited', () => {
    const requestPermission = vi.fn(() => new Promise(() => {}));
    harness({ DeviceOrientationEvent: withPermission(requestPermission) }).compass.start();
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it('starts the 1 second wait only after the viewer has answered', async () => {
    let answer;
    const h = harness({ DeviceOrientationEvent: withPermission(() => new Promise((r) => { answer = r; })) });
    const result = h.compass.start();
    h.advance(10_000);
    answer('granted');
    await Promise.resolve();
    h.emit(safari(90));
    expect(await result).toBe('ready');
  });

  it.each([
    ['denied', () => Promise.resolve('denied')],
    ['rejected', () => Promise.reject(new DOMException('no gesture', 'NotAllowedError'))],
  ])('answers refused when the permission is %s, and listens to nothing', async (_, ask) => {
    const h = harness({ DeviceOrientationEvent: withPermission(ask) });
    expect(await h.compass.start()).toBe('refused');
    expect(h.listening()).toBe(0);
  });
});

describe('Device Heading, stop and a hidden app', () => {
  const running = async () => {
    const h = harness();
    const result = h.compass.start();
    h.emit(chrome(0));
    await result;
    return h;
  };

  it('leaves no listener or timer after stop', async () => {
    const h = await running();
    h.compass.stop();
    expect(h.listening()).toBe(0);
    expect(h.timers).toEqual([]);
  });

  it('stop during the wait leaves nothing behind and answers stopped', async () => {
    const h = harness();
    const result = h.compass.start();
    h.compass.stop();
    expect(await result).toBe('stopped');
    expect(h.listening()).toBe(0);
    expect(h.timers).toEqual([]);
  });

  it('stop while the permission question is open starts nothing after the answer', async () => {
    let answer;
    const h = harness({ DeviceOrientationEvent: withPermission(() => new Promise((r) => { answer = r; })) });
    const result = h.compass.start();
    h.compass.stop();
    answer('granted');
    expect(await result).toBe('stopped');
    await Promise.resolve();
    expect(h.listening()).toBe(0);
    expect(h.timers).toEqual([]);
  });

  it('does not listen while hidden, and listens again on return', async () => {
    const h = await running();
    h.setHidden(true);
    expect(h.listening()).toBe(h.docListeners.size); // only the visibility listener
    h.setHidden(false);
    h.advance(1000);
    h.emit(chrome(180));
    expect(h.headings).toEqual([0, 180]);
  });

  it('stays off on return after stop', async () => {
    const h = await running();
    h.setHidden(true);
    h.compass.stop();
    h.setHidden(false);
    expect(h.listening()).toBe(0);
  });

  it('does not count hidden time as waiting for a compass', async () => {
    const h = harness();
    const result = h.compass.start();
    h.setHidden(true);
    h.advance(10_000);
    h.setHidden(false);
    h.emit(chrome(90));
    expect(await result).toBe('ready');
  });
});

describe('Device Heading, called twice', () => {
  it('asks and listens once', async () => {
    const h = harness();
    const first = h.compass.start();
    const second = h.compass.start();
    h.emit(chrome(0));
    expect([await first, await second]).toEqual(['ready', 'ready']);
    expect(h.headings).toEqual([0]);
    expect(h.timers).toEqual([]);
  });

  it('a late refusal of a stopped start does not end the next one', async () => {
    const answers = [];
    const h = harness({ DeviceOrientationEvent: withPermission(() => new Promise((r) => { answers.push(r); })) });
    h.compass.start();
    h.compass.stop();
    const next = h.compass.start();
    answers[0]('denied');
    answers[1]('granted');
    await Promise.resolve();
    await Promise.resolve();
    h.emit(safari(90));
    expect(await next).toBe('ready');
  });
});

describe('Device Heading, how often and how far it moves', () => {
  // `at(deg)` is the Chrome event for a phone pointing `deg` from north.
  const at = (deg) => chrome((360 - deg) % 360);
  const runningAt = async (deg) => {
    const h = harness();
    const result = h.compass.start();
    h.emit(at(deg));
    await result;
    h.advance(1000);
    h.headings.length = 0;
    return h;
  };

  it('goes the short way round: 350 to 10 passes 0, not 180', async () => {
    const h = await runningAt(350);
    h.emit(at(10));
    h.advance(1000);
    expect(h.headings).toEqual([0, 5, 8]); // and stops: 2 degrees short is under the limit
  });

  it(`ignores changes under ${MIN_CHANGE_DEG} degrees`, async () => {
    const h = await runningAt(359);
    h.emit(at(1));
    h.advance(1000);
    expect(h.headings).toEqual([]);
    h.emit(at(2));
    h.advance(1000);
    expect(h.headings).toEqual([2]);
  });

  it('sends at most 10 updates a second and does not lose the last reading', async () => {
    const h = await runningAt(0);
    for (let i = 1; i <= 100; i += 1) { h.emit(at(i % 2 ? 40 : 320)); h.advance(10); }
    expect(h.headings.length).toBeLessThanOrEqual(11);
    h.emit(at(90));
    h.emit(at(180)); // last one, inside the window
    h.advance(2000);
    expect(Math.abs(h.headings.at(-1) - 180)).toBeLessThan(MIN_CHANGE_DEG);
    expect(h.timers).toEqual([]);
  });

  it('sends a lone reading that arrives inside the window, once the window is over', async () => {
    const h = harness();
    const result = h.compass.start();
    h.emit(at(0));
    await result;
    h.emit(at(90));
    expect(h.headings).toEqual([0]);
    h.advance(UPDATE_INTERVAL_MS);
    expect(h.headings).toEqual([0, 45]);
  });

  it('shows the new direction at once on return, without turning there', async () => {
    const h = await runningAt(0);
    h.setHidden(true);
    h.setHidden(false);
    h.emit(at(180));
    h.advance(1000);
    expect(h.headings).toEqual([180]);
  });
});
