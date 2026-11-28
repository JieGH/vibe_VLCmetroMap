// Field log (#173): the first walk's estimate against the real walk time, so the estimate can be judged on the
// street (is straight line x 1.3 often over a minute out?). Dev builds only; nothing is stored or sent.

/** The single switch. Off in production builds. */
export const JOURNEY_FIELD_LOG = Boolean(import.meta.env?.DEV);

/** One walk's log: start(estimate) once, finish() once. */
export const createWalkLog = ({ enabled = JOURNEY_FIELD_LOG, log = console.info, now = Date.now } = {}) => {
  let started = null;
  return {
    start(estimatedMin, metres) {
      if (enabled && !started) started = { estimatedMin, metres, at: now() };
    },
    finish() {
      if (!started) return;
      const { estimatedMin, metres, at } = started;
      started = null;
      log('[journey walk]', { estimatedMin, actualMin: Math.round(((now() - at) / 60000) * 10) / 10, metres });
    },
  };
};
