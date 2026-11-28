import { describe, it, expect } from 'vitest';
import { createJourneyFollow, shouldFitJourney } from './journeyFollow';

const hand = { originalEvent: {} };

describe('createJourneyFollow', () => {
  it('a hand gesture pauses following; the app\'s own camera move does not', () => {
    const f = createJourneyFollow();
    f.gate.onUserStart({});
    f.gate.onMoveEnd();
    expect(f.isPaused()).toBe(false);
    f.gate.onUserStart(hand);
    f.gate.onMoveEnd();
    expect(f.isPaused()).toBe(true);
  });

  it('stays paused through later programmatic moves until resumed (recenter)', () => {
    const f = createJourneyFollow();
    f.gate.onUserStart(hand);
    f.gate.onUserStart({});
    f.gate.onMoveEnd();
    expect(f.isPaused()).toBe(true);
    f.resume();
    expect(f.isPaused()).toBe(false);
  });
});

describe('shouldFitJourney', () => {
  it('skips only On trip while paused', () => {
    expect(shouldFitJourney({ view: 'trip', paused: true })).toBe(false);
    expect(shouldFitJourney({ view: 'trip', paused: false })).toBe(true);
    expect(shouldFitJourney({ view: 'detail', paused: true })).toBe(true);
  });
});
