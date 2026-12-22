// Countdown Heat
//
// The colour an Arrival's countdown is drawn in: hot when the train is due,
// cool when it is a long way off.
//
// Two constraints shape this, both from docs/research/transit-ui-best-practice.md:
//
// 1. Colour is never the only signal. TCRP 45 §3.5.1 — "even if routes are
//    color-coded, do not let the color of the route be the only identifier" —
//    and there are only about nine distinguishable colours to go round, which
//    this network has already spent on ten Lines. So the ramp is confined to
//    the countdown value, Line identity always rides on a labelled badge, and
//    the countdown always shows its number. The colour is redundant encoding.
// 2. Text must clear 4.5:1 (WCAG 2.2 SC 1.4.3). One ramp cannot do that on
//    both themes: the amber this ramp is built around measures 9.20:1 on the
//    dark panel and 1.80:1 on white. Hence two ramps of the same hue order,
//    each tuned to its own backdrop, and a test that fails if either drifts.

// The panel each ramp was measured against. Exported so the test asserts
// contrast against the real backdrop rather than an assumed one; these track
// --bg-panel-solid in index.css.
export const HEAT_BACKDROP = {
  dark: '#1e1e24',
  light: '#ffffff',
};

// A train inside this many seconds reads as "arrived" rather than counted down
// further — the last few seconds of a countdown are noise, not signal.
export const DUE_THRESHOLD_SECONDS = 30;

// Ordered hottest first. `maxSeconds` is inclusive.
export const HEAT_BANDS = [
  { key: 'due', maxSeconds: DUE_THRESHOLD_SECONDS, dark: '#ff6369', light: '#c62828' },
  { key: 'imminent', maxSeconds: 120, dark: '#ff8b3d', light: '#a34500' },
  { key: 'soon', maxSeconds: 300, dark: '#ffb224', light: '#7a5200' },
  { key: 'waiting', maxSeconds: 600, dark: '#a7c957', light: '#4d7c0f' },
  { key: 'distant', maxSeconds: Infinity, dark: '#3dd68c', light: '#146c43' },
];

/**
 * The colour for a countdown of `seconds`, on `theme`.
 */
export const countdownHeat = (seconds, theme) => {
  const ramp = theme === 'light' ? 'light' : 'dark';
  const band = HEAT_BANDS.find((b) => seconds <= b.maxSeconds) ?? HEAT_BANDS[HEAT_BANDS.length - 1];
  return band[ramp];
};

// Past this many minutes a countdown stops counting and shows the clock time (#278).
// The one copy of the rule: ask showsClock, never compare against 60 elsewhere.
export const COUNTDOWN_MAX_MINUTES = 60;

/** True when the rounded minutes would read more than 60, so 3629 s is "60" and 3630 s is the clock. */
export const showsClock = (seconds) => Math.round(seconds / 60) > COUNTDOWN_MAX_MINUTES;

const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** 'HH:MM' (24-hour, device time) of an epoch-ms moment, such as a row's targetTimestamp. */
export const clockAt = (ms) => hhmm(new Date(ms));

/** 'HH:MM' of `seconds` from `nowMs`, rounded to the nearest minute, for rows that only know seconds. */
export const clockIn = (seconds, nowMs) => clockAt(Math.round((nowMs + seconds * 1000) / 60000) * 60000);

/** The clock a row shows: its own targetTimestamp when it has one, else `seconds` from `nowMs`. */
export const expectedClock = (targetMs, seconds, nowMs) => (targetMs != null ? clockAt(targetMs) : clockIn(seconds, nowMs));

/**
 * The number this ramp is drawn next to: `dueLabel` ("Arriving" in English) inside
 * `DUE_THRESHOLD_SECONDS`, whole seconds under a minute, whole minutes up to 60,
 * and past that the `clock` ('HH:MM' of the expected time, delay included).
 * Every countdown display in the app reads off this, so the wording can't
 * drift between the map's expanded marker, the Station panel, and the board.
 * `dueLabel` defaults to the English word so callers that don't pass a
 * translation keep their existing behaviour. A caller that omits `clock`
 * throws past 60 minutes rather than print a wrong time.
 */
export const countdownLabel = (seconds, dueLabel = 'Arriving', clock) => {
  if (seconds <= DUE_THRESHOLD_SECONDS) return dueLabel;
  if (seconds < 60) return String(Math.round(seconds));
  if (showsClock(seconds)) {
    if (!clock) throw new Error('countdownLabel: past 60 minutes it needs the clock time');
    return clock;
  }
  return String(Math.round(seconds / 60));
};

/**
 * The unit to display beside `countdownLabel`'s number, as an `i18n`
 * `common.*` key suffix ('sec' or 'min'), or null when the label is the
 * Due word or a clock time (no unit to show).
 */
export const countdownUnit = (seconds) => {
  if (seconds <= DUE_THRESHOLD_SECONDS || showsClock(seconds)) return null;
  if (seconds < 60) return 'sec';
  return 'min';
};

export default countdownHeat;
