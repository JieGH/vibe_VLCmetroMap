// Where the user is along a Journey on the On trip view (#173, #175 section 4). Pure.
// A Live Journey does not detect that the user has boarded (CONTEXT.md): progress comes from position and the clock.
import { getDistance } from '../../utils/geoUtils';

/** Within this of a boarding stop (or the Destination) counts as there. */
export const NEAR_STOP_M = 40;

/** Index into leg.stopNames of the stop the vehicle is at, from the timetable offsets and the clock. */
export const currentStopIndex = (leg, nowMin) => {
  const last = leg.stopIds.length - 1;
  const offsets = leg.stopOffsets ?? leg.stopIds.map((_, i) => (i * (leg.arriveMin - leg.departMin)) / Math.max(1, last)); // fallback: evenly spaced
  let at = 0;
  offsets.forEach((o, i) => { if (leg.departMin + o <= nowMin) at = i; });
  return at;
};

/**
 * Steps: a Walk Leg is one step; a Ride Leg is Board then Ride. The current step is the first not done:
 * - Walk: done within NEAR_STOP_M of the next boarding stop (or the Destination), or once the next departure has passed.
 * - Board: done once the planned departure time has passed.
 * - Ride: done once the alight time has passed.
 * @param {import('./journeyShape').Journey} journey a live Journey
 * @param {{nowMin: number, position?: [number, number]|null}} ctx
 * @returns {{steps: {kind: 'walk'|'board'|'ride', legIndex: number, status: 'done'|'current'|'next'}[], current: number, arrived: boolean, stopIndex: number}}
 */
export const tripProgress = (journey, { nowMin, position }) => {
  const near = (place) => Boolean(position && getDistance(position, place.coordinates) <= NEAR_STOP_M);
  const steps = [];
  journey.legs.forEach((leg, legIndex) => {
    if (leg.type === 'walk') steps.push({ kind: 'walk', legIndex });
    else steps.push({ kind: 'board', legIndex }, { kind: 'ride', legIndex });
  });
  const done = ({ kind, legIndex }) => {
    const leg = journey.legs[legIndex];
    if (kind === 'board') return nowMin >= leg.departMin;
    if (kind === 'ride') return nowMin >= leg.arriveMin;
    const next = journey.legs[legIndex + 1];
    return next ? near(next.from) || nowMin >= next.departMin : near(leg.to) || nowMin >= journey.arriveMin;
  };
  const first = steps.findIndex((s) => !done(s));
  const current = first === -1 ? steps.length : first;
  const rideLeg = steps[current]?.kind === 'ride' ? journey.legs[steps[current].legIndex] : null;
  return {
    steps: steps.map((s, i) => ({ ...s, status: i < current ? 'done' : i === current ? 'current' : 'next' })),
    current,
    arrived: current === steps.length,
    stopIndex: rideLeg ? currentStopIndex(rideLeg, nowMin) : -1,
  };
};
