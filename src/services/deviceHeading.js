export const NO_COMPASS_AFTER_MS = 1000;
export const MIN_CHANGE_DEG = 3;
export const UPDATE_INTERVAL_MS = 100; // at most 10 updates a second
export const SMOOTHING = 0.5; // share of the remaining turn taken by each update

const RAD = Math.PI / 180;

// Direction on the ground of the top of the screen and the back of the phone, weighted by how flat the screen lies:
// the top alone when flat, the back alone when upright or past it (so rolling an upright phone changes nothing).
// Matrix R = Rz(alpha) Rx(beta) Ry(gamma) maps device to east/north/up:
// https://www.w3.org/TR/orientation-event/ (Appendix A)
const fromAngles = (alpha, beta, gamma, screenAngle) => {
  const [a, b, g, s] = [alpha, beta, gamma, screenAngle].map((deg) => deg * RAD);
  const [x, y] = [Math.sin(s), Math.cos(s)]; // screen top in device coordinates
  const w = Math.max(0, Math.cos(b) * Math.cos(g));
  const east = w * (x * (Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g))
    - y * Math.sin(a) * Math.cos(b))
    - (1 - w) * (Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const north = w * (x * (Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g))
    + y * Math.cos(a) * Math.cos(b))
    - (1 - w) * (Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  return (Math.atan2(east, north) / RAD + 360) % 360;
};

// A compass direction from either kind of event, or null when it is not one.
const readHeading = (event, win) => {
  const angle = win.screen?.orientation?.angle;
  // iPhone browsers. Measured from the top of the phone in portrait, so the screen angle is added.
  if (Number.isFinite(event.webkitCompassHeading)) {
    if (event.webkitCompassAccuracy < 0) return null;
    // window.orientation first: iOS 16.4 swapped screen.orientation.angle in landscape (bugs.webkit.org 254863).
    return (event.webkitCompassHeading + (win.orientation ?? angle ?? 0) + 360) % 360;
  }
  const { absolute, alpha, beta, gamma } = event;
  if (absolute !== true || ![alpha, beta, gamma].every(Number.isFinite)) return null;
  return fromAngles(alpha, beta, gamma, angle ?? win.orientation ?? 0);
};

const EVENTS = ['deviceorientationabsolute', 'deviceorientation'];

export const createDeviceHeading = ({
  onHeading,
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) => {
  let started = null; // the promise of the start() in force
  let settle = null; // resolves the pending start(); null once it has answered
  let waitTimer = null;
  let target = 0; // the latest reading
  let shown = null; // the last heading sent out
  let shownAt = 0;
  let updateTimer = null;

  // Steps towards the latest reading the short way round, again after each interval until it is close enough.
  const update = () => {
    updateTimer = null;
    let next = target;
    if (shown !== null) {
      const turn = ((target - shown + 540) % 360) - 180;
      if (Math.abs(turn) < MIN_CHANGE_DEG) return;
      const step = Math.sign(turn) * Math.max(MIN_CHANGE_DEG, Math.abs(turn) * SMOOTHING);
      next = (shown + step + 360) % 360;
    }
    shown = next;
    shownAt = now();
    if (next !== target) updateTimer = setTimer(update, UPDATE_INTERVAL_MS);
    onHeading(shown); // last, so a stop() from inside it also cancels that timer
  };

  const onReading = (event) => {
    const heading = readHeading(event, win);
    if (heading === null) return;
    clearTimer(waitTimer);
    target = heading;
    if (updateTimer === null) {
      const wait = shown === null ? 0 : shownAt + UPDATE_INTERVAL_MS - now();
      if (wait > 0) updateTimer = setTimer(update, wait);
      else update();
    }
    answer('ready');
  };

  const answer = (result) => {
    settle?.(result);
    settle = null;
  };

  // Sensor on: listen, and while start() is still waiting, give the compass its second.
  const listen = () => {
    if (doc?.hidden) return;
    EVENTS.forEach((type) => win.addEventListener(type, onReading));
    if (settle) waitTimer = setTimer(() => stop('noCompass'), NO_COMPASS_AFTER_MS);
  };

  const unlisten = () => {
    clearTimer(waitTimer);
    clearTimer(updateTimer);
    updateTimer = null;
    shown = null;
    EVENTS.forEach((type) => win.removeEventListener(type, onReading));
  };

  const onVisibility = () => { unlisten(); listen(); };

  const stop = (result = 'stopped') => {
    started = null;
    unlisten();
    doc?.removeEventListener('visibilitychange', onVisibility);
    answer(result);
  };

  return {
    stop: () => stop(),

    start() {
      if (started) return started;
      if (!win) return Promise.resolve('noCompass');
      // Safari only asks inside a press, so nothing may be awaited before this line.
      // `true` asks for the absolute reading (magnetometer) too.
      const asked = win.DeviceOrientationEvent?.requestPermission?.(true);
      started = new Promise((resolve) => {
        settle = resolve;
        const begin = () => {
          if (settle !== resolve) return; // stopped while the question was open
          doc?.addEventListener('visibilitychange', onVisibility);
          listen();
        };
        if (!asked) begin();
        else {
          const refuse = () => { if (settle === resolve) stop('refused'); };
          asked.then((granted) => (granted === 'granted' ? begin() : refuse()), refuse);
        }
      });
      return started;
    },
  };
};
