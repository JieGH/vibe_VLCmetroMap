import { createUserGestureGate } from './centrePin';

/** Map events that start a camera move; only the ones carrying a hand `originalEvent` count (see the gate). */
export const FOLLOW_START_EVENTS = ['movestart', 'dragstart', 'zoomstart', 'rotatestart', 'pitchstart'];

/**
 * Auto-follow for On trip: a hand gesture (drag, pinch, wheel) pauses it, the app's own fits never do.
 * `resume` is the recenter and the reset on a view change.
 */
export const createJourneyFollow = () => {
  let paused = false;
  const gate = createUserGestureGate(() => {}, { onHandStart: () => { paused = true; } });
  return {
    gate,
    isPaused: () => paused,
    resume: () => { paused = false; },
  };
};

/** The camera re-frames unless On trip is paused by a hand gesture. Detail always fits: it only fits on a view change. */
export const shouldFitJourney = ({ view, paused }) => !(view === 'trip' && paused);
